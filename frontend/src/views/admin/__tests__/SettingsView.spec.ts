import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";

import enCommon from "@/i18n/locales/en/common";
import enSettings from "@/i18n/locales/en/admin/settings";
import zhCommon from "@/i18n/locales/zh/common";
import zhSettings from "@/i18n/locales/zh/admin/settings";
import TotpStepUpDialog from "@/components/auth/TotpStepUpDialog.vue";
import SettingsView from "../SettingsView.vue";
import { adminAPI } from "@/api";
import PlatformPricingFallbackSettings from "../settings/PlatformPricingFallbackSettings.vue";
import { identityPresets, type OutboundIdentityView } from "@/api/admin/outboundIdentity";
import { identityPolicyFixture } from "@/components/account/__tests__/identityPolicyFixture";
import { cssPixels, installAppStyles } from "@/__tests__/appStyles";

import { useApiReadFixtures } from "@/__tests__/apiReadFixtures";
import { expectConsoleDiagnostic } from "@/__tests__/networkGuard";

useApiReadFixtures({
  "/admin/affiliates/users": { items: [], total: 0 },
  "/admin/usage/search-users": [],
  "/admin/users/1?include_deleted=true": { id: 1, email: "user1@example.test", username: "User 1", role: "user", status: "active" },
  "/admin/users/2?include_deleted=true": { id: 2, email: "user2@example.test", username: "User 2", role: "user", status: "active" },
  "/admin/users/3?include_deleted=true": { id: 3, email: "user3@example.test", username: "User 3", role: "user", status: "active" },
  "/admin/users/7?include_deleted=true": { id: 7, email: "user7@example.test", username: "User 7", role: "user", status: "active" },
});

// Runtime detection and installation have their own component suite. These
// settings workflow tests must not call the local runtime management API.
vi.mock("@/views/admin/settings/CodexCLIRuntimeSettings.vue", () => ({
  default: { template: '<div data-testid="codex-cli-runtime-settings-stub" />' },
}));
// The access-key card starts two reads even while its settings tab is hidden.
// Keep those independent management APIs inside the same fixture boundary.
vi.mock("@/api/admin/adminAccessKeys", async (original) => ({
  ...await original<typeof import("@/api/admin/adminAccessKeys")>(),
  list: vi.fn().mockResolvedValue({ items: [], permissions: [] }),
}));
vi.mock("@/api/admin/groups", async (original) => ({
  ...await original<typeof import("@/api/admin/groups")>(),
  getAllIncludingInactive: vi.fn().mockResolvedValue([]),
}));

const { getCodexErrorMessages, patchCodexErrorMessages, codexErrorFixture } = vi.hoisted(() => {
  const fixture = {
    revision: "r1",
    custom_enabled: false,
    items: [
      { key: "rate_limit_exceeded", auto_switch_allowed: true, auto_switch: false, group: "service", public_code: "rate_limit_exceeded", default_message: "当前请求受到频率限制，请稍后再试。", custom_message: null, effective_message: "当前请求受到频率限制，请稍后再试。" },
      { key: "output_length_limit", auto_switch_allowed: false, auto_switch: false, group: "media", public_code: null, default_message: "输出已达到长度上限，可缩小请求范围或调整输出上限。", custom_message: null, effective_message: "输出已达到长度上限，可缩小请求范围或调整输出上限。" },
    ],
  };
  return {
    codexErrorFixture: fixture,
    getCodexErrorMessages: vi.fn().mockResolvedValue(fixture),
    patchCodexErrorMessages: vi.fn(),
  };
});
vi.mock("@/api/admin/settings", async (original) => ({
  ...await original<typeof import("@/api/admin/settings")>(),
  getCodexErrorMessages,
  patchCodexErrorMessages,
}));

const { getOutboundIdentity, updateOutboundIdentity } = vi.hoisted(() => ({
  getOutboundIdentity: vi.fn(), updateOutboundIdentity: vi.fn(),
}));
vi.mock("@/api/admin/outboundIdentity", async (original) => ({
  ...await original<typeof import("@/api/admin/outboundIdentity")>(),
  getOutboundIdentity, updateOutboundIdentity,
}));

function outboundIdentityFixture(): OutboundIdentityView {
  const identities = identityPresets.map(preset => ({ preset, user_agent: `${preset}/3.9.0`, originator: preset, version: "3.9.0", source: "compiled_default", headers: {} }));
  return { settings: { profiles: {}, defaults: {} }, presets: identities, effective: identities, declarations: [], account_policies: identityPolicyFixture() };
}

const {
  getSettings,
  updateSettings,
  getWebSearchEmulationConfig,
  updateWebSearchEmulationConfig,
  getAdminApiKey,
  regenerateAdminApiKey,
  deleteAdminApiKey,
  testSmtpConnection,
  sendTestEmail,
  getOverloadCooldownSettings,
  updateOverloadCooldownSettings,
  getRateLimit429CooldownSettings,
  updateRateLimit429CooldownSettings,
  getPanelRateLimitSettings,
  updatePanelRateLimitSettings,
  getStreamTimeoutSettings,
  updateStreamTimeoutSettings,
  getRectifierSettings,
  updateRectifierSettings,
  getBetaPolicySettings,
  updateBetaPolicySettings,
  getOllamaCloudUsageSettings,
  updateOllamaCloudUsageSettings,
  getGroups,
  listProxies,
  getProviders,
  updateProvider,
  createProvider,
  deleteProvider,
  fetchPublicSettings,
  clearPublicSettingsCache,
  adminSettingsFetch,
  showError,
  showSuccess,
  listAffiliateUsers,
  lookupAffiliateUsers,
  updateAffiliateUser,
  clearAffiliateUser,
  batchAffiliateRate,
} = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  getWebSearchEmulationConfig: vi.fn(),
  updateWebSearchEmulationConfig: vi.fn(),
  getAdminApiKey: vi.fn(),
  regenerateAdminApiKey: vi.fn(),
  deleteAdminApiKey: vi.fn(),
  testSmtpConnection: vi.fn(),
  sendTestEmail: vi.fn(),
  getOverloadCooldownSettings: vi.fn(),
  updateOverloadCooldownSettings: vi.fn(),
  getRateLimit429CooldownSettings: vi.fn(),
  updateRateLimit429CooldownSettings: vi.fn(),
  getPanelRateLimitSettings: vi.fn().mockResolvedValue({
    enabled: true,
    user_rpm: 240,
    heavy_rpm: 60,
    exempt_admin: true,
    public_ip_rpm: 300,
  }),
  updatePanelRateLimitSettings: vi.fn().mockImplementation(async (payload) => payload),
  getStreamTimeoutSettings: vi.fn(),
  updateStreamTimeoutSettings: vi.fn(),
  getRectifierSettings: vi.fn(),
  updateRectifierSettings: vi.fn(),
  getBetaPolicySettings: vi.fn(),
  updateBetaPolicySettings: vi.fn(),
  getOllamaCloudUsageSettings: vi.fn().mockResolvedValue({
    enabled: false,
    interval_minutes: 60,
    debounce_minutes: 1,
  }),
  updateOllamaCloudUsageSettings: vi.fn().mockImplementation(async (payload) => payload),
  getGroups: vi.fn(),
  listProxies: vi.fn(),
  getProviders: vi.fn(),
  updateProvider: vi.fn(),
  createProvider: vi.fn(),
  deleteProvider: vi.fn(),
  fetchPublicSettings: vi.fn(),
  clearPublicSettingsCache: vi.fn(),
  adminSettingsFetch: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  listAffiliateUsers: vi.fn(),
  lookupAffiliateUsers: vi.fn(),
  updateAffiliateUser: vi.fn(),
  clearAffiliateUser: vi.fn(),
  batchAffiliateRate: vi.fn(),
}));

const localeRef = ref("zh-CN");

vi.mock("@/api/admin/affiliates", () => ({
  default: {
    listUsers: listAffiliateUsers,
    lookupUsers: lookupAffiliateUsers,
    updateUserSettings: updateAffiliateUser,
    clearUserSettings: clearAffiliateUser,
    batchSetRate: batchAffiliateRate,
  },
  affiliatesAPI: {
    listUsers: listAffiliateUsers,
    lookupUsers: lookupAffiliateUsers,
    updateUserSettings: updateAffiliateUser,
    clearUserSettings: clearAffiliateUser,
    batchSetRate: batchAffiliateRate,
  },
}));


vi.mock("@/api", () => ({
  adminAPI: {
    settings: {
      getSettings,
      updateSettings,
      getWebSearchEmulationConfig,
      updateWebSearchEmulationConfig,
      getAdminApiKey,
      regenerateAdminApiKey,
      deleteAdminApiKey,
      testSmtpConnection,
      sendTestEmail,
      getOverloadCooldownSettings,
      updateOverloadCooldownSettings,
      getRateLimit429CooldownSettings,
      updateRateLimit429CooldownSettings,
      getPanelRateLimitSettings,
      updatePanelRateLimitSettings,
      getStreamTimeoutSettings,
      updateStreamTimeoutSettings,
      getRectifierSettings,
      updateRectifierSettings,
      getBetaPolicySettings,
      updateBetaPolicySettings,
      getRegistrationEmailBlacklist: vi.fn().mockResolvedValue({ emails: [], max: 20000 }),
      resetWebSearchUsage: vi.fn().mockResolvedValue({}),
      testWebSearchEmulation: vi.fn().mockResolvedValue({ success: true }),
    },
    accounts: {
      getOllamaCloudUsageSettings,
      updateOllamaCloudUsageSettings,
    },
    groups: {
      getAll: getGroups,
    },
    proxies: {
      list: listProxies,
    },
    payment: {
      getProviders,
      updateProvider,
      createProvider,
      deleteProvider,
    },
  },
}));

vi.mock("@/stores", () => ({
  useAppStore: () => ({
    showError,
    showSuccess,
    showWarning: vi.fn(),
    showInfo: vi.fn(),
    fetchPublicSettings,
    clearPublicSettingsCache,
  }),
}));

vi.mock("@/stores/adminSettings", () => ({
  useAdminSettingsStore: () => ({
    fetch: adminSettingsFetch,
  }),
}));

// Keep the real appearance card mounted; isolate its API/store boundaries just
// as the other settings sections do. Its publication behavior has its own suite.
vi.mock("@/stores/app", () => ({
  useAppStore: () => ({
    consoleAppearancePreview: null,
    applyConsoleAppearance: vi.fn(),
    showSuccess,
  }),
}));
vi.mock("@/api/admin/appearance", async () => {
  const { defaultConsoleAppearance } = await import("@/types/appearance");
  return {
    getConsoleAppearance: vi.fn().mockImplementation(async () => defaultConsoleAppearance()),
    saveConsoleAppearance: vi.fn(),
  };
});

vi.mock("@/composables/useClipboard", () => ({
  useClipboard: () => ({
    copyToClipboard: vi.fn(),
  }),
}));

vi.mock("@/utils/apiError", () => ({
  extractApiErrorMessage: () => "error",
  extractI18nErrorMessage: () => "error",
}));

vi.mock("vue-i18n", async () => {
  const actual = await vi.importActual<typeof import("vue-i18n")>("vue-i18n");
  const translations: Record<string, string> = {
    "admin.settings.gatewayForwarding.openaiCodexVersionEffective": "Currently effective: {version} ({source})",
    "admin.settings.features.affiliate.customUsers.resetMessage": "Reset {email}",
    "admin.settings.wechatConnect.title": "微信登录",
    "admin.settings.wechatConnect.description": "用于微信开放平台或公众号/小程序的第三方登录配置。",
    "admin.settings.wechatConnect.enabledLabel": "启用微信登录",
    "admin.settings.wechatConnect.enabledHint": "开启后可使用微信第三方登录回调与授权配置。",
    "admin.settings.wechatConnect.appIdLabel": "AppID",
    "admin.settings.wechatConnect.appIdPlaceholder": "微信开放平台 AppID",
    "admin.settings.wechatConnect.appSecretLabel": "AppSecret",
    "admin.settings.wechatConnect.appSecretConfiguredPlaceholder": "密钥已配置，留空以保留当前值。",
    "admin.settings.wechatConnect.appSecretPlaceholder": "微信开放平台 AppSecret",
    "admin.settings.wechatConnect.appSecretConfiguredHint": "密钥已配置，留空以保留当前值。",
    "admin.settings.wechatConnect.appSecretHint": "填写后会覆盖当前微信密钥。",
    "admin.settings.wechatConnect.modeLabel": "模式",
    "admin.settings.wechatConnect.openModeLabel": "非微信环境使用开放平台",
    "admin.settings.wechatConnect.openModeHint": "浏览器不在微信内时，自动走开放平台扫码授权。",
    "admin.settings.wechatConnect.mpModeLabel": "微信环境使用公众号",
    "admin.settings.wechatConnect.mpModeHint": "浏览器在微信内时，自动走公众号授权。",
    "admin.settings.wechatConnect.redirectUrlLabel": "回调地址",
    "admin.settings.wechatConnect.redirectUrlPlaceholder": "https://your-site.com/api/v1/auth/oauth/wechat/callback",
    "admin.settings.wechatConnect.generateAndCopy": "使用当前站点生成并复制",
    "admin.settings.wechatConnect.redirectUrlSetAndCopied": "已使用当前站点生成回调地址并复制到剪贴板",
    "admin.settings.wechatConnect.frontendRedirectUrlLabel": "前端回调地址",
    "admin.settings.wechatConnect.frontendRedirectUrlPlaceholder": "/auth/wechat/callback",
    "admin.settings.wechatConnect.frontendRedirectUrlHint": "通常用于前端路由回调地址，需与后端配置保持一致。",
    "admin.settings.authSourceDefaults.title": "认证来源默认值",
    "admin.settings.authSourceDefaults.description": "按注册来源配置新用户默认余额、并发、订阅与授权策略。",
    "admin.settings.authSourceDefaults.requireEmailLabel": "第三方注册强制补充邮箱",
    "admin.settings.authSourceDefaults.requireEmailHint": "启用后，Linux DO、OIDC、微信注册缺少邮箱时必须先补充邮箱地址。",
    "admin.settings.authSourceDefaults.enabledHint": "以下默认值会在该来源注册新用户时发放；首次绑定时授权仅作用于已有账号绑定该来源。",
    "admin.settings.authSourceDefaults.sources.email.title": "邮箱注册",
    "admin.settings.authSourceDefaults.sources.email.description": "适用于邮箱密码注册的新用户默认配额。",
    "admin.settings.authSourceDefaults.sources.linuxdo.title": "Linux DO 登录",
    "admin.settings.authSourceDefaults.sources.linuxdo.description": "适用于 Linux DO 第三方注册的新用户默认配额。",
    "admin.settings.authSourceDefaults.sources.oidc.title": "OIDC 登录",
    "admin.settings.authSourceDefaults.sources.oidc.description": "适用于 OIDC 第三方注册的新用户默认配额。",
    "admin.settings.authSourceDefaults.sources.wechat.title": "微信登录",
    "admin.settings.authSourceDefaults.sources.wechat.description": "适用于微信第三方注册的新用户默认配额。",
    "admin.settings.authSourceDefaults.grantOnFirstBindLabel": "首次绑定时授权",
    "admin.settings.authSourceDefaults.grantOnFirstBindHint": "已有账号首次绑定该来源时发放默认权益。",
    "admin.settings.authSourceDefaults.defaultSubscriptionsLabel": "默认订阅",
    "admin.settings.authSourceDefaults.defaultSubscriptionsHint": "仅对当前认证来源生效，未配置时不追加来源专属订阅。",
    "admin.settings.authSourceDefaults.noSourceSubscriptions": "当前来源未配置专属默认订阅。",
    "admin.settings.paymentVisibleMethods.methodLabel": "{title} 可见方式",
    "admin.settings.paymentVisibleMethods.methodHint": "控制前台结算页是否展示该方式，以及展示时使用的来源键。",
    "admin.settings.paymentVisibleMethods.sourceLabel": "支付来源",
    "admin.settings.paymentVisibleMethods.sourceHint": "启用后必须明确选择一个来源；未配置状态不会对外展示该支付方式。",
    "admin.settings.paymentVisibleMethods.sourceRequiredError": "{title} 已启用，请先选择支付来源。",
    "admin.settings.payment.configGuide": "查看支付配置说明",
    "admin.settings.payment.findProvider": "查看支持的支付方式",
    "admin.settings.openaiExperimentalScheduler.title": "OpenAI 实验调度策略",
    "admin.settings.openaiExperimentalScheduler.description": "默认关闭。开启后仅影响本网关在 OpenAI 账号间的实验性调度选择逻辑，不代表上游 OpenAI 官方能力。",
    "admin.settings.openaiExperimentalScheduler.lowRatePriorityTitle": "低倍率优先",
    "admin.settings.openaiExperimentalScheduler.lowRatePriorityDescription": "开启后优先选择计费倍率较低的账号；倍率相同时，再比较账号优先级和当前负载等。启用实验调度策略后，此开关不生效。",
    "admin.settings.openaiExperimentalScheduler.oauthRateTitle": "OAuth 调度参考倍率",
    "admin.settings.openaiExperimentalScheduler.oauthRatePriorityDescription": "同一分组同时包含 API Key 和 OAuth 账号时，OAuth 账号按此倍率与已探测的 API Key 计费倍率一起排序。",
    "admin.settings.openaiExperimentalScheduler.oauthRateWeightedDescription": "同一分组同时包含 API Key 和 OAuth 账号时，计算“计费倍率”得分时，OAuth 账号按此倍率参与计算。",
    "admin.settings.openaiExperimentalScheduler.stickyWeightedTitle": "粘性加权",
    "admin.settings.openaiExperimentalScheduler.stickyWeightedDescription": "开启后 previous_response_id 和 session_hash 粘性进入高级调度打分；关闭时仍按旧逻辑硬命中粘性账号。",
    "admin.settings.openaiExperimentalScheduler.subscriptionPriorityTitle": "订阅优先",
    "admin.settings.openaiExperimentalScheduler.subscriptionPriorityDescription": "开启后先在 ChatGPT 订阅账号池中按权值选取；订阅池拿不到席位时再回退到非订阅账号池。",
    "admin.settings.openaiExperimentalScheduler.weightsTitle": "调度权值覆盖",
    "admin.settings.openaiExperimentalScheduler.weightsDescription": "留空时使用配置/环境变量值；配置未设置时使用内置默认值。页面非空设置优先。",
    "admin.settings.openaiExperimentalScheduler.defaultPlaceholder": "配置/默认：{value}",
    "admin.settings.openaiExperimentalScheduler.topKLabel": "TopK",
    "admin.settings.openaiExperimentalScheduler.priorityWeight": "优先级",
    "admin.settings.openaiExperimentalScheduler.loadWeight": "负载",
    "admin.settings.openaiExperimentalScheduler.queueWeight": "排队",
    "admin.settings.openaiExperimentalScheduler.errorRateWeight": "错误率",
    "admin.settings.openaiExperimentalScheduler.ttftWeight": "首包延迟",
    "admin.settings.openaiExperimentalScheduler.resetWeight": "重置窗口",
    "admin.settings.openaiExperimentalScheduler.quotaHeadroomWeight": "额度余量",
    "admin.settings.openaiExperimentalScheduler.upstreamCostWeight": "计费倍率",
    "admin.settings.openaiExperimentalScheduler.previousResponseWeight": "previous_response 粘性",
    "admin.settings.openaiExperimentalScheduler.sessionStickyWeight": "session_hash 粘性",
    "admin.settings.openaiFastPolicy.summaryTargetModels": "目标模型",
    "admin.settings.openaiFastPolicy.summaryAllModels": "全部模型",
    "admin.settings.openaiFastPolicy.summaryOtherModels": "其他模型",
    "admin.settings.openaiFastPolicy.summaryAction.filter": "过滤",
    "admin.settings.openaiFastPolicy.summaryAction.pass": "透传",
    "admin.settings.security.passkeyDeploymentHint":
      "请由服务器运维在部署配置中将 webauthn.enabled 设为 true，填写 webauthn.rp_id（仅域名）与 webauthn.rp_origins（完整 HTTPS 来源），然后重启服务。",
    "admin.settings.site.uploadImage": "上传图片",
    "admin.settings.site.remove": "移除",
    "admin.settings.platformQuota.platform": "平台",
    "admin.settings.platformQuota.daily": "日限额 (USD)",
    "admin.settings.platformQuota.weekly": "周限额 (USD)",
    "admin.settings.platformQuota.monthly": "月限额 (USD, 30天滚动)",
    "admin.settings.platformQuota.placeholder": "不限",
    "admin.settings.defaults.defaultPlatformQuotas": "默认平台限额（注册时分配）",
    "admin.settings.defaults.defaultPlatformQuotasHint": "新用户注册时自动写入平台限额记录；已有用户不受影响。留空 = 该平台该窗口不限制。",
    "admin.settings.defaults.platformQuotaNotice": "月限额为 30 天滚动窗口，非自然月",
    "admin.settings.authSourceDefaults.platformQuotasOverride": "平台限额覆盖",
    "admin.settings.authSourceDefaults.platformQuotasOverrideHint": "留空的字段继承「系统默认平台限额」；填 0 表示禁止该窗口使用。",
  };
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, string>) =>
        (translations[key] ?? key).replace(/\{(\w+)\}/g, (_, token) => params?.[token] ?? `{${token}}`),
      locale: localeRef,
    }),
  };
});

const AppLayoutStub = { template: "<div><slot /></div>" };
const ToggleStub = defineComponent({
  props: {
    modelValue: {
      type: Boolean,
      default: false,
    },
  },
  emits: ["update:modelValue"],
  inheritAttrs: false,
  setup(props, { attrs, emit }) {
    return () =>
      h("input", {
        ...attrs,
        class: "toggle-stub",
        type: "checkbox",
        checked: props.modelValue,
        onChange: (event: Event) => {
          emit("update:modelValue", (event.target as HTMLInputElement).checked);
        },
      });
  },
});

const SelectStub = defineComponent({
  props: {
    modelValue: {
      type: [String, Number, Boolean, null],
      default: "",
    },
    options: {
      type: Array,
      default: () => [],
    },
    placeholder: {
      type: String,
      default: "",
    },
  },
  emits: ["update:modelValue", "change"],
  setup(props, { emit }) {
    const onChange = (event: Event) => {
      const target = event.target as HTMLSelectElement;
      emit("update:modelValue", target.value);
      const option =
        (props.options as Array<Record<string, unknown>>).find(
          (item) => String(item.value ?? "") === target.value,
        ) ?? null;
      emit("change", target.value, option);
    };

    return () =>
      h(
        "select",
        {
          class: "select-stub",
          value: props.modelValue ?? "",
          "data-placeholder": props.placeholder,
          onChange,
        },
        (props.options as Array<Record<string, unknown>>).map((option) =>
          h(
            "option",
            {
              key: `${String(option.value ?? "")}:${String(option.label ?? "")}`,
              value: option.value as string,
            },
            String(option.label ?? ""),
          ),
        ),
      );
  },
});

const ImageUploadStub = defineComponent({
  props: {
    modelValue: {
      type: String,
      default: "",
    },
    uploadLabel: {
      type: String,
      default: "",
    },
    removeLabel: {
      type: String,
      default: "",
    },
    placeholder: {
      type: String,
      default: "",
    },
  },
  setup(props) {
    return () =>
      h("div", {
        class: "image-upload-stub",
        "data-model-value": props.modelValue,
        "data-upload-label": props.uploadLabel,
        "data-remove-label": props.removeLabel,
        "data-placeholder": props.placeholder,
      });
  },
});

const baseSettingsResponse = {
  pricing_fallback_models: {
    anthropic: 'claude-sonnet-4-5-20250929',
    openai: 'gpt-6.1-sol',
    gemini: 'gemini-2.5-pro',
    antigravity: 'claude-sonnet-4-5-20250929',
    grok: 'grok-4.5',
    kimi: 'kimi-k2.5',
    zhipu: 'glm-5.1',
    deepseek: 'deepseek-v4-pro',
    minimax: 'MiniMax-M2.7',
    stepfun: 'step-3.5-flash',
    opencode_go: '',
    typesafe: '',
    command_code: '',
    cline: '',
  },
  registration_enabled: true,
  email_verify_enabled: false,
  registration_email_suffix_whitelist: [],
  promo_code_enabled: true,
  invitation_code_enabled: false,
  password_reset_enabled: false,
  totp_enabled: false,
  totp_encryption_key_configured: false,
  passkey_enabled: true,
  passkey_configured: true,
  passkey_rp_id: "sub3.nebula-spaces.com",
  passkey_rp_origins: ["https://sub3.nebula-spaces.com"],
  default_balance: 0,
  default_concurrency: 1,
  default_subscriptions: [],
  site_name: "Sub2API",
  site_logo: "",
  site_subtitle: "",
  api_base_url: "",
  contact_info: "",
  doc_url: "",
  home_content: "",
  compact_home_enabled: false,
  hide_ccs_import_button: false,
  table_default_page_size: 20,
  table_page_size_options: [10, 20, 50, 100],
  backend_mode_enabled: false,
	client_disconnect_consecutive_ban_enabled: true,
	client_disconnect_consecutive_ban_threshold: 10,
  custom_menu_items: [],
  custom_endpoints: [],
  frontend_url: "",
  frontend_url_allowlist: [],
  smtp_host: "",
  smtp_port: 587,
  smtp_username: "",
  smtp_password_configured: false,
  smtp_from_email: "",
  smtp_from_name: "",
  smtp_use_tls: true,
  turnstile_enabled: false,
  turnstile_site_key: "",
  turnstile_secret_key_configured: false,
  tencent_captcha_enabled: false,
  tencent_captcha_app_id: "",
  tencent_captcha_app_secret_key_configured: false,
  tencent_captcha_cloud_secret_id_configured: false,
  tencent_captcha_cloud_secret_key_configured: false,
  api_key_acl_trust_forwarded_ip: true,
  forwarded_client_ip_headers: [],
  linuxdo_connect_enabled: false,
  linuxdo_connect_client_id: "",
  linuxdo_connect_client_secret_configured: false,
  linuxdo_connect_redirect_url: "",
  wechat_connect_enabled: true,
  wechat_connect_app_id: "wx-app-id-123",
  wechat_connect_app_secret_configured: true,
  wechat_connect_open_enabled: false,
  wechat_connect_mp_enabled: true,
  wechat_connect_mode: "mp",
  wechat_connect_scopes: "",
  wechat_connect_redirect_url:
    "https://admin.example.com/api/v1/auth/oauth/wechat/callback",
  wechat_connect_frontend_redirect_url: "/auth/wechat/callback",
  oidc_connect_enabled: false,
  oidc_connect_provider_name: "OIDC",
  oidc_connect_client_id: "",
  oidc_connect_client_secret_configured: false,
  oidc_connect_issuer_url: "",
  oidc_connect_discovery_url: "",
  oidc_connect_authorize_url: "",
  oidc_connect_token_url: "",
  oidc_connect_userinfo_url: "",
  oidc_connect_jwks_url: "",
  oidc_connect_scopes: "openid email profile",
  oidc_connect_redirect_url: "",
  oidc_connect_frontend_redirect_url: "/auth/oidc/callback",
  oidc_connect_token_auth_method: "client_secret_post",
  oidc_connect_use_pkce: true,
  oidc_connect_validate_id_token: true,
  oidc_connect_allowed_signing_algs: "RS256,ES256,PS256",
  oidc_connect_clock_skew_seconds: 120,
  oidc_connect_require_email_verified: false,
  oidc_connect_userinfo_email_path: "",
  oidc_connect_userinfo_id_path: "",
  oidc_connect_userinfo_username_path: "",
  enable_model_fallback: false,
  fallback_model_anthropic: "",
  fallback_model_openai: "",
  fallback_model_gemini: "",
  fallback_model_antigravity: "",
  grok_default_text_model: "grok-4.5",
  grok_cross_client_model_map_enabled: false,
  enable_identity_patch: false,
  identity_patch_prompt: "",
  ops_monitoring_enabled: false,
  ops_realtime_monitoring_enabled: false,
  ops_query_mode_default: "auto",
  ops_metrics_interval_seconds: 60,
  min_claude_code_version: "",
  max_claude_code_version: "",
  allow_ungrouped_key_scheduling: false,
  min_codex_version: "",
  max_codex_version: "",
  codex_cli_only_allow_app_server_clients: false,
  codex_cli_only_engine_fingerprint_signals: "",
  codex_cli_only_blacklist: "",
  codex_cli_only_whitelist: "",
  enable_fingerprint_unification: true,
  enable_metadata_passthrough: false,
  enable_cch_signing: false,
  enable_claude_oauth_system_prompt_injection: true,
  claude_oauth_system_prompt: "",
  claude_oauth_system_prompt_blocks: "",
  enable_anthropic_cache_ttl_1h_injection: false,
  rewrite_message_cache_control: false,
  enable_client_dateline_normalization: true,
  antigravity_user_agent_version: "",
  openai_codex_user_agent: "",
  openai_codex_ws_enabled: true,
  openai_codex_http_ws_enabled: false,
  openai_codex_ws_deployment_allowed: true,
  payment_enabled: true,
  payment_min_amount: 1,
  payment_max_amount: 10000,
  payment_daily_limit: 50000,
  payment_order_timeout_minutes: 30,
  payment_max_pending_orders: 3,
  payment_enabled_types: [],
  payment_balance_disabled: false,
  payment_balance_recharge_multiplier: 1,
  payment_subscription_usd_to_cny_rate: 0,
  payment_recharge_fee_rate: 0,
  payment_recharge_bonus_tiers: [],
  payment_recharge_bonus_mode: "bonus",
  payment_recharge_bonus_notice: "",
  payment_load_balance_strategy: "round-robin",
  payment_product_name_prefix: "",
  payment_product_name_suffix: "",
  payment_help_image_url: "",
  payment_help_text: "",
  payment_cancel_rate_limit_enabled: false,
  payment_cancel_rate_limit_max: 10,
  payment_cancel_rate_limit_window: 1,
  payment_cancel_rate_limit_unit: "day",
  payment_cancel_rate_limit_window_mode: "rolling",
  payment_visible_method_alipay_source: "alipay_direct",
  payment_visible_method_wxpay_source: "invalid-source",
  payment_visible_method_alipay_enabled: true,
  payment_visible_method_wxpay_enabled: true,
  openai_low_upstream_rate_priority_enabled: false,
  codex_legacy_client_profile_compatibility_enabled: false,
  openai_oauth_scheduling_rate_multiplier: 1,
  openai_advanced_scheduler_enabled: false,
  openai_advanced_scheduler_sticky_weighted_enabled: false,
  openai_advanced_scheduler_subscription_priority_enabled: false,
  openai_advanced_scheduler_lb_top_k: "",
  openai_advanced_scheduler_weight_priority: "",
  openai_advanced_scheduler_weight_load: "",
  openai_advanced_scheduler_weight_queue: "",
  openai_advanced_scheduler_weight_error_rate: "",
  openai_advanced_scheduler_weight_ttft: "",
  openai_advanced_scheduler_weight_reset: "",
  openai_advanced_scheduler_weight_quota_headroom: "",
  openai_advanced_scheduler_weight_upstream_cost: "",
  openai_advanced_scheduler_weight_previous_response: "",
  openai_advanced_scheduler_weight_session_sticky: "",
  openai_advanced_scheduler_effective_lb_top_k: "7",
  openai_advanced_scheduler_effective_weight_priority: "1",
  openai_advanced_scheduler_effective_weight_load: "1",
  openai_advanced_scheduler_effective_weight_queue: "0.7",
  openai_advanced_scheduler_effective_weight_error_rate: "0.8",
  openai_advanced_scheduler_effective_weight_ttft: "0.5",
  openai_advanced_scheduler_effective_weight_reset: "0",
  openai_advanced_scheduler_effective_weight_quota_headroom: "0",
  openai_advanced_scheduler_effective_weight_upstream_cost: "0",
  openai_advanced_scheduler_effective_weight_previous_response: "5",
  openai_advanced_scheduler_effective_weight_session_sticky: "3",
  balance_low_notify_enabled: false,
  balance_low_notify_threshold: 0,
  balance_low_notify_recharge_url: "",
  subscription_expiry_notify_enabled: true,
  account_quota_notify_enabled: false,
  account_quota_notify_emails: [],
  // 平台限额嵌套字段（新后端契约）
  default_platform_quotas: {
    anthropic:   { daily: null, weekly: null, monthly: null },
    openai:      { daily: null, weekly: 12.5, monthly: null },
    gemini:      { daily: null, weekly: null, monthly: 200 },
    antigravity: { daily: null, weekly: null, monthly: null },
  },
};

function mountView(attachTo?: HTMLElement) {
  return mount(SettingsView, {
    attachTo,
    global: {
      stubs: {
        AppLayout: AppLayoutStub,
        RouterLink: RouterLinkStub,
        teleport: true,

        Select: SelectStub,
        Toggle: ToggleStub,
        Icon: true,
        ConfirmDialog: true,
        PaymentProviderList: true,
        PaymentProviderDialog: true,
        GroupBadge: true,
        GroupOptionItem: true,
        ProxySelector: true,
        ImageUpload: ImageUploadStub,
        BackupSettings: true,
        // The image task panel has its own suite; it reads the auth store, which
        // this view-level fixture does not install.
        ImageTaskSettings: true,
      },
    },
  });
}

async function openPaymentTab(wrapper: ReturnType<typeof mountView>) {
  const paymentTabButton = wrapper
    .findAll("button")
    .find((node) => node.text().includes("admin.settings.tabs.payment"));

  expect(paymentTabButton).toBeDefined();
  await paymentTabButton?.trigger("click");
  await flushPromises();
}

async function openSecurityTab(wrapper: ReturnType<typeof mountView>) {
  const securityTabButton = wrapper
    .findAll("button")
    .find((node) => node.text().includes("admin.settings.tabs.security"));

  expect(securityTabButton).toBeDefined();
  await securityTabButton?.trigger("click");
  await flushPromises();
}

async function openGatewayTab(wrapper: ReturnType<typeof mountView>) {
  const gatewayTabButton = wrapper
    .findAll("button")
    .find((node) => node.text().includes("admin.settings.tabs.gateway"));

  expect(gatewayTabButton).toBeDefined();
  await gatewayTabButton?.trigger("click");
  await flushPromises();
}

async function openIdentityTab(wrapper: ReturnType<typeof mountView>) {
  const button = wrapper.findAll("button").find(node => node.text().includes("admin.settings.tabs.identity"));
  expect(button).toBeDefined();
  await button!.trigger("click");
  await flushPromises();
}

async function editClaudeIdentityVersion(wrapper: ReturnType<typeof mountView>, version: string) {
  const editor = wrapper.get('[data-testid="outbound-identity-settings"]');
  await editor.get('[data-identity-preset="claude"] input').setValue(version);
}

async function openUsersTab(wrapper: ReturnType<typeof mountView>) {
  const usersTabButton = wrapper
    .findAll("button")
    .find((node) => node.text().includes("admin.settings.tabs.users"));

  expect(usersTabButton).toBeDefined();
  await usersTabButton?.trigger("click");
  await flushPromises();
}

describe("admin SettingsView parser and cancellation boundaries", () => {
  beforeEach(() => {
    getSettings.mockReset().mockResolvedValue({})
    updateSettings.mockReset().mockResolvedValue({})
    getGroups.mockReset().mockResolvedValue([])
    listProxies.mockReset().mockResolvedValue([])
    getProviders.mockReset().mockResolvedValue([])
    updateProvider.mockReset()
    createProvider.mockReset()
    deleteProvider.mockReset()
    showError.mockReset()
    showSuccess.mockReset()
  })

  it("round-trips Claude prompt blocks and preserves cache controls and ordering", () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      expect(vm.parseClaudeOAuthSystemPromptCacheControl(true)).toEqual({ enabled: true, ttl: '5m' })
      expect(vm.parseClaudeOAuthSystemPromptCacheControl({ ttl: '1h' })).toEqual({ enabled: true, ttl: '1h' })
      expect(vm.parseClaudeOAuthSystemPromptCacheControl(false)).toEqual({ enabled: false, ttl: '5m' })
      expect(vm.parseClaudeOAuthSystemPromptBlocks('')).toHaveLength(3)
      expect(vm.parseClaudeOAuthSystemPromptBlocks('{')).toHaveLength(3)
      expect(vm.parseClaudeOAuthSystemPromptBlocks('{"blocks":[]}')).toHaveLength(3)
      const blocks = vm.parseClaudeOAuthSystemPromptBlocks(JSON.stringify({ blocks: [{ text: 'custom', cache_control: true }, { text: 'off', enabled: false }] }))
      expect(blocks).toHaveLength(2)
      expect(blocks[0].cacheControlEnabled).toBe(true)
      expect(blocks[1].enabled).toBe(false)
      vm.claudeOAuthSystemPromptBlocks = blocks
      vm.toggleClaudeOAuthSystemPromptBlock(99)
      vm.toggleClaudeOAuthSystemPromptBlock(0)
      expect(blocks[0].expanded).toBe(false)
      vm.moveClaudeOAuthSystemPromptBlock(0, 1)
      expect(vm.claudeOAuthSystemPromptBlocks[1].text).toBe('custom')
      vm.moveClaudeOAuthSystemPromptBlock(0, -1)
      expect(vm.claudeOAuthSystemPromptBlocks[1].text).toBe('custom')
      vm.applyClaudeOAuthSystemPromptPreset(0, 'billing')
      expect(vm.claudeOAuthSystemPromptBlocks[0].text).toBe('{billing_header}')
      vm.applyClaudeOAuthSystemPromptPreset(0, 'system')
      expect(vm.claudeOAuthSystemPromptBlocks[0].text).toBe(vm.defaultClaudeCodeSystemPrompt)
      vm.applyClaudeOAuthSystemPromptPreset(0, 'expansion')
      expect(vm.claudeOAuthSystemPromptBlocks[0].cacheControlEnabled).toBe(true)
      vm.markClaudeOAuthSystemPromptBlockCustom(vm.claudeOAuthSystemPromptBlocks[0])
      const serialized = vm.serializeClaudeOAuthSystemPromptBlocksToJSON(vm.claudeOAuthSystemPromptBlocks)
      expect(JSON.parse(serialized)[0].cache_control).toEqual({ type: 'ephemeral', ttl: '5m' })
      vm.removeClaudeOAuthSystemPromptBlock(1)
      expect(vm.claudeOAuthSystemPromptBlocks).toHaveLength(1)
      vm.addClaudeOAuthSystemPromptBlock()
      expect(vm.claudeOAuthSystemPromptBlocks).toHaveLength(2)
      vm.resetClaudeOAuthSystemPromptBlocks()
      expect(vm.claudeOAuthSystemPromptBlocks).toHaveLength(3)
      expect(JSON.parse(vm.form.claude_oauth_system_prompt_blocks)).toHaveLength(3)
    } finally {
      wrapper.unmount()
    }
  })

  it("validates web-search quotas and preserves provider state when reset is cancelled", async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.webSearchConfig.providers = [{ type: 'brave', api_key: 'key', quota_limit: 100, quota_used: 25 }]
      expect(vm.formatSubscribedAt(null)).toBe('')
      expect(vm.parseSubscribedAt('')).toBeNull()
      expect(vm.parseSubscribedAt('2026-01-02')).toBe(1767312000)
      expect(vm.quotaPercentage(vm.webSearchConfig.providers[0])).toBe(25)
      expect(vm.quotaPercentage({ quota_limit: 0 })).toBe(0)
      vm.toggleProviderExpand(0)
      vm.apiKeyVisible[0] = true
      vm.addWebSearchProvider()
      expect(vm.webSearchConfig.providers).toHaveLength(2)
      vm.webSearchConfig.providers[1].quota_used = 25
      vm.removeWebSearchProvider(0)
      expect(vm.expandedProviders[0]).toBe(true)
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
      await vm.resetWebSearchUsage(0)
      expect(vm.webSearchConfig.providers[0].quota_used).toBe(25)
      confirm.mockReturnValue(true)
      await vm.resetWebSearchUsage(0)
      expect(vm.webSearchConfig.providers[0].quota_used).toBe(0)
      vm.webSearchConfig.providers[0].quota_limit = 0.5
      expect(await vm.saveWebSearchConfig()).toBe(false)
      expect(updateWebSearchEmulationConfig).not.toHaveBeenCalled()
      vm.webSearchConfig.providers[0].quota_limit = 0
      expect(await vm.saveWebSearchConfig()).toBe(true)
      expect(updateWebSearchEmulationConfig).toHaveBeenCalledWith(expect.objectContaining({ providers: [expect.objectContaining({ quota_limit: null })] }))
      await vm.copyApiKey(99)
      expect(showError).toHaveBeenLastCalledWith('admin.settings.webSearchEmulation.apiKeyPlaceholder')
      vm.wsTestQuery = ' query '
      await vm.testWebSearchProvider()
      expect(vm.wsTestResult).toEqual({ success: true })
    } finally {
      wrapper.unmount()
    }
  })

  it("validates affiliate rates and submits explicit clearing without empty updates", async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      expect(vm.parseRebateRate("")).toBeNull()
      expect(vm.parseRebateRate(30)).toBe(30)
      expect(vm.parseRebateRate("101")).toBeUndefined()
      expect(vm.parseRebateRate("bad")).toBeUndefined()
      vm.openAffiliateModal(null)
      expect(vm.affiliateModalCanSubmit).toBe(false)
      await vm.submitAffiliateModal()
      expect(updateAffiliateUser).not.toHaveBeenCalled()
      vm.selectAffiliateUser({ id: 7, email: "user@example.test" })
      vm.affiliateModal.code = " invite "
      vm.affiliateModal.rate = "25"
      expect(vm.affiliateModalCanSubmit).toBe(true)
      listAffiliateUsers.mockResolvedValue({ items: [], total: 0 })
      updateAffiliateUser.mockResolvedValue({})
      await vm.submitAffiliateModal()
      expect(updateAffiliateUser).toHaveBeenCalledWith(7, { aff_code: "INVITE", aff_rebate_rate_percent: 25 })
      vm.affiliateModal.editingEntry = { user_id: 7, aff_rebate_rate_percent: 25 }
      vm.affiliateModal.mode = "edit"
      vm.affiliateModal.code = ""
      vm.affiliateModal.rate = ""
      expect(vm.affiliateModalCanSubmit).toBe(true)
      await vm.submitAffiliateModal()
      expect(updateAffiliateUser).toHaveBeenLastCalledWith(7, { clear_rebate_rate: true })
      vm.affiliateModal.editingEntry = null
      expect(vm.affiliateModalCanSubmit).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("drops stale affiliate selections and applies batch rates only to selected users", async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      listAffiliateUsers.mockResolvedValue({ items: [{ user_id: 1 }, { user_id: 2 }], total: 2 })
      await vm.loadAffiliateUsers()
      vm.toggleAffiliateSelectAll({ target: { checked: true } })
      expect(vm.affiliateState.selected).toEqual([1, 2])
      vm.toggleAffiliateSelect(1)
      vm.toggleAffiliateSelect(1)
      expect(vm.affiliateState.selected).toEqual([2, 1])
      listAffiliateUsers.mockResolvedValue({ items: [{ user_id: 2 }], total: 1 })
      await vm.loadAffiliateUsers()
      expect(vm.affiliateState.selected).toEqual([2])
      vm.openAffiliateBatchModal()
      vm.affiliateBatchModal.rate = "12.5"
      batchAffiliateRate.mockResolvedValue({})
      await vm.submitAffiliateBatchModal()
      expect(batchAffiliateRate).toHaveBeenCalledWith({ user_ids: [2], aff_rebate_rate_percent: 12.5 })
      expect(vm.affiliateState.selected).toEqual([])
      vm.openAffiliateBatchModal()
      expect(vm.affiliateBatchModal.open).toBe(false)
      vm.changeAffiliatePage(0)
      expect(vm.affiliateState.page).toBe(1)
      vm.toggleAffiliateSelectAll({ target: { checked: false } })
      expect(vm.affiliateState.selected).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })

  it("keeps provider drafts local on conflicts and persists valid toggles, reorder, and deletion", async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    const provider = { id: 1, provider_key: "alipay", name: "Alipay", enabled: false, refund_enabled: true, allow_user_refund: true, supported_types: ["alipay"] }
    try {
      await flushPromises()
      getProviders.mockResolvedValue({ data: [{ ...provider, supported_types: null }] })
      await vm.loadProviders()
      expect(vm.providers[0].supported_types).toEqual([])
      vm.providers = [provider, { ...provider, id: 2, provider_key: "easypay", enabled: true, supported_types: ["alipay"] }]
      await vm.handleToggleField(provider, "enabled")
      expect(updateProvider).not.toHaveBeenCalled()
      expect(vm.showProviderDialog).toBe(false)
      expect(showError).toHaveBeenCalledWith("admin.settings.payment.enableConflict")
      vm.handleToggleField(provider, "refund_enabled")
      expect(updateProvider).toHaveBeenCalledWith(1, { refund_enabled: false, allow_user_refund: false })
      await vm.handleToggleType(provider, "wechat")
      expect(updateProvider).toHaveBeenLastCalledWith(1, { supported_types: ["alipay", "wechat"] })
      await vm.handleReorderProviders([{ id: 1, sort_order: 2 }])
      expect(updateProvider).toHaveBeenLastCalledWith(1, { sort_order: 2 })
      vm.confirmDeleteProvider(provider)
      expect(vm.deletingProviderId).toBe(1)
      deleteProvider.mockRejectedValueOnce(new Error('offline'))
      await vm.handleDeleteProvider()
      expect(vm.deletingProviderId).toBe(1)
      expect(vm.showDeleteProviderDialog).toBe(true)
      expect(showError).toHaveBeenCalled()
      deleteProvider.mockResolvedValue({})
      await vm.handleDeleteProvider()
      expect(deleteProvider).toHaveBeenCalledTimes(2)
      expect(vm.deletingProviderId).toBeNull()
      expect(vm.showDeleteProviderDialog).toBe(false)
      await vm.handleDeleteProvider()
      expect(deleteProvider).toHaveBeenCalledTimes(2)
    } finally {
      wrapper.unmount()
    }
  })

  it("renders every settings section without persisting drafts while navigating", async () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      for (const tab of vm.settingsTabs) {
        vm.selectSettingsTab(tab.key)
        await nextTick()
        expect(vm.activeTab).toBe(tab.key)
        expect(wrapper.find('[data-test="settings-body-scroll"]').exists()).toBe(true)
      }
      expect(updateSettings).not.toHaveBeenCalled()
      expect(updateProvider).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it("accepts only bounded unique integer page sizes", () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      expect(vm.parseTablePageSizeOptionsInput("")).toBeNull()
      expect(vm.parseTablePageSizeOptionsInput("20, 5,20,1000")).toEqual([5, 20, 1000])
      expect(vm.parseTablePageSizeOptionsInput("4,20")).toBeNull()
      expect(vm.parseTablePageSizeOptionsInput("20,1001")).toBeNull()
      expect(vm.parseTablePageSizeOptionsInput("20,2.5")).toBeNull()
      expect(vm.formatTablePageSizeOptions([5, 20])).toBe("5, 20")
    } finally {
      wrapper.unmount()
    }
  })

  it("normalizes trusted client-IP headers and rejects malformed, duplicate, and excess entries", () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      expect(vm.normalizeForwardedClientIpHeaders(null)).toEqual([])
      expect(vm.normalizeForwardedClientIpHeaders([" x-forwarded-for ", "X-Forwarded-For", "bad header", 3])).toEqual(["X-Forwarded-For"])
      vm.form.forwarded_client_ip_headers = []
      expect(vm.addForwardedClientIpHeader("bad header")).toBe("invalid")
      expect(vm.addForwardedClientIpHeader("x-real-ip")).toBe("added")
      expect(vm.addForwardedClientIpHeader("X-Real-IP")).toBe("duplicate")
      vm.form.forwarded_client_ip_headers = Array.from({ length: 16 }, (_, i) => `X-Header-${i}`)
      expect(vm.addForwardedClientIpHeader("x-extra")).toBe("full")
      vm.showForwardedClientIpHeaderError("invalid")
      vm.showForwardedClientIpHeaderError("full")
      expect(showError).toHaveBeenCalledTimes(2)
      vm.removeForwardedClientIpHeader("X-Header-0")
      expect(vm.form.forwarded_client_ip_headers).toHaveLength(15)
    } finally {
      wrapper.unmount()
    }
  })

  it("commits pasted client-IP headers while preserving duplicate behavior and composition", () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      vm.form.forwarded_client_ip_headers = []
      vm.forwardedClientIpHeaderDraft = "x-one"
      const composing = { isComposing: true, key: "Enter", preventDefault: vi.fn() }
      vm.handleForwardedClientIpHeaderKeydown(composing)
      expect(composing.preventDefault).not.toHaveBeenCalled()
      expect(vm.forwardedClientIpHeaderDraft).toBe("x-one")
      const enter = { isComposing: false, key: "Enter", preventDefault: vi.fn() }
      vm.handleForwardedClientIpHeaderKeydown(enter)
      expect(enter.preventDefault).toHaveBeenCalledOnce()
      expect(vm.form.forwarded_client_ip_headers).toEqual(["X-One"])
      const paste = { clipboardData: { getData: () => "x-two, X-Two; bad header\nx-three" }, preventDefault: vi.fn() }
      vm.handleForwardedClientIpHeaderPaste(paste)
      expect(paste.preventDefault).toHaveBeenCalledOnce()
      expect(vm.form.forwarded_client_ip_headers).toEqual(["X-One", "X-Two", "X-Three"])
      vm.forwardedClientIpHeaderDraft = ""
      vm.handleForwardedClientIpHeaderKeydown({ isComposing: false, key: "Backspace", preventDefault: vi.fn() })
      expect(vm.form.forwarded_client_ip_headers).toEqual(["X-One", "X-Two"])
    } finally {
      wrapper.unmount()
    }
  })

  it("round-trips Codex client rows without retaining empty entries", () => {
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      expect(vm.parseCodexEntriesToRows("")).toEqual([])
      expect(vm.parseCodexEntriesToRows("{")).toEqual([])
      expect(vm.parseCodexEntriesToRows("{}")).toEqual([])
      const rows = vm.parseCodexEntriesToRows(JSON.stringify([
        { originator: " codex ", ua_contains: ["a", 2, "b"], skip_engine_fingerprint: true },
        { originator: 3 },
      ]))
      expect(rows).toEqual([
        { originator: " codex ", uaContains: "a, b", skipEngineFingerprint: true },
        { originator: "", uaContains: "", skipEngineFingerprint: false },
      ])
      expect(JSON.parse(vm.serializeCodexRowsToJSON(rows))).toEqual([{ originator: "codex", ua_contains: ["a", "b"], skip_engine_fingerprint: true }])
      expect(vm.serializeCodexRowsToJSON([{ originator: "", uaContains: "" }])).toBe("")
      vm.addCodexBlacklistRow()
      vm.removeCodexBlacklistRow(0)
      vm.addCodexWhitelistRow()
      vm.removeCodexWhitelistRow(0)
      vm.addCodexFingerprintRow()
      expect(vm.codexFingerprintNoRequired).toBe(true)
      vm.removeCodexFingerprintRow(0)
    } finally {
      wrapper.unmount()
    }
  })

  it("keeps the last settings payload when saving fails and allows a clean retry", async () => {
    getSettings.mockResolvedValue({ site_name: "Original" })
    updateSettings.mockRejectedValueOnce(new Error("offline"))
    const wrapper = mountView()
    const vm = wrapper.vm as any
    try {
      await flushPromises()
      vm.form.site_name = "Changed"
      await vm.saveSettings()
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ site_name: "Changed" }))
      expect(showError).toHaveBeenCalled()
      expect(vm.saving).toBe(false)
      expect(vm.loadFailed).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })
})

describe("admin SettingsView second-wave panel workflows", () => {
  beforeEach(() => {
    getSettings.mockReset().mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockReset().mockResolvedValue({});
    getWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    updateWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    getAdminApiKey.mockReset().mockResolvedValue({ exists: false, masked_key: "" });
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getGroups.mockReset().mockResolvedValue([]);
    getProviders.mockReset().mockResolvedValue({ data: [] });
    listProxies.mockReset().mockResolvedValue({ items: [] });
    getOverloadCooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_minutes: 10 });
    updateOverloadCooldownSettings.mockReset().mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_seconds: 5 });
    updateRateLimit429CooldownSettings.mockReset().mockImplementation(async payload => payload);
    getStreamTimeoutSettings.mockReset().mockResolvedValue({ enabled: true, action: "temp_unsched", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
    updateStreamTimeoutSettings.mockReset().mockImplementation(async payload => payload);
    getRectifierSettings.mockReset().mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: [] });
    updateRectifierSettings.mockReset().mockImplementation(async payload => payload);
    getBetaPolicySettings.mockReset().mockResolvedValue({ rules: [] });
    updateBetaPolicySettings.mockReset().mockImplementation(async payload => payload);
    showError.mockReset();
    showSuccess.mockReset();
  });

  it("moves tab selection and focus with arrows, boundaries, Home, and End without saving", async () => {
    const wrapper = mountView(document.body);
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
      callback(0);
      return 1;
    });
    try {
      await flushPromises();
      const general = wrapper.get("#settings-tab-general");
      expect(general.attributes("aria-selected")).toBe("true");
      await general.trigger("keydown", { key: "ArrowLeft" });
      expect(wrapper.get("#settings-tab-backup").attributes("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(wrapper.get("#settings-tab-backup").element);
      expect(wrapper.get('[data-test="settings-save-bar"]').exists()).toBe(true);
      await wrapper.get("#settings-tab-backup").trigger("keydown", { key: "ArrowRight" });
      expect(wrapper.get("#settings-tab-general").attributes("aria-selected")).toBe("true");
      await general.trigger("keydown", { key: "End" });
      expect(wrapper.get("#settings-tab-backup").attributes("aria-selected")).toBe("true");
      await wrapper.get("#settings-tab-backup").trigger("keydown", { key: "ArrowDown" });
      expect(wrapper.get("#settings-tab-general").attributes("aria-selected")).toBe("true");
      await general.trigger("keydown", { key: "Home" });
      expect(general.attributes("aria-selected")).toBe("true");
      await general.trigger("keydown", { key: "Enter" });
      expect(general.attributes("aria-selected")).toBe("true");
      expect(updateSettings).not.toHaveBeenCalled();
      expect(updateOutboundIdentity).not.toHaveBeenCalled();
    } finally {
      raf.mockRestore();
      wrapper.unmount();
    }
  });

  it("adds, reorders, removes, and persists custom menu items and endpoints", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      vm.form.custom_menu_items = [
        { id: "docs", label: "Docs", icon_svg: "", url: "https://docs.example.test", visibility: "user", sort_order: 0, hide_open_button: false },
        { id: "status", label: "Status", icon_svg: "", url: "https://status.example.test", visibility: "admin", sort_order: 1, hide_open_button: true },
      ];
      await nextTick();
      const menuCard = wrapper.findAll(".card").find(card => card.text().includes("admin.settings.customMenu.title"))!;
      expect(menuCard.exists()).toBe(true);
      const endpointCard = wrapper.findAll(".card").find(card => card.text().includes("admin.settings.site.customEndpoints.title"))!;
      await menuCard.findAll("button").find(button => button.text().includes("admin.settings.customMenu.add"))!.trigger("click");
      expect(vm.form.custom_menu_items.map((item: any) => item.sort_order)).toEqual([0, 1, 2]);
      vm.moveMenuItem(0, 1);
      expect(vm.form.custom_menu_items.map((item: any) => item.id)).toEqual(["status", "docs", ""]);
      expect(vm.form.custom_menu_items.map((item: any) => item.sort_order)).toEqual([0, 1, 2]);
      vm.moveMenuItem(2, 1);
      vm.moveMenuItem(0, -1);
      expect(vm.form.custom_menu_items.map((item: any) => item.id)).toEqual(["status", "docs", ""]);
      vm.removeMenuItem(1);
      expect(vm.form.custom_menu_items.map((item: any) => item.id)).toEqual(["status", ""]);
      expect(vm.form.custom_menu_items.map((item: any) => item.sort_order)).toEqual([0, 1]);
      await endpointCard.findAll("button").find(button => button.text().includes("admin.settings.site.customEndpoints.add"))!.trigger("click");
      const endpoint = vm.form.custom_endpoints[0];
      endpoint.name = "Status";
      endpoint.endpoint = "https://status.example.test/health";
      endpoint.description = "Health";
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
        custom_menu_items: [
          { id: "status", label: "Status", icon_svg: "", url: "https://status.example.test", visibility: "admin", sort_order: 0, hide_open_button: true },
          { id: "", label: "", icon_svg: "", url: "", visibility: "user", sort_order: 1 },
        ],
        custom_endpoints: [{ name: "Status", endpoint: "https://status.example.test/health", description: "Health" }],
      }));
    } finally { wrapper.unmount(); }
  });

  it("normalizes agreement documents, rejects duplicate routes, and forbids removing the last enabled document", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, login_agreement_enabled: true, login_agreement_documents: [
      { id: " Terms ", title: " Terms ", content_md: " # Terms " },
      { id: "", title: "Privacy", content_md: " # Privacy " },
      { id: "", title: "", content_md: "" },
    ] });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await wrapper.get("#settings-tab-agreement").trigger("click");
      const removeButtons = wrapper.findAll(".card").find(card => card.text().includes("协议文档"))!.findAll("button").filter(button => button.classes().includes("text-red-400"));
      expect(removeButtons.every(button => button.attributes("disabled") === undefined)).toBe(true);
      vm.form.login_agreement_documents = [{ id: "terms", title: "Terms", content_md: "Terms" }];
      await nextTick();
      expect(wrapper.findAll(".card").find(card => card.text().includes("协议文档"))!.findAll("button").filter(button => button.classes().includes("text-red-400"))[0].attributes("disabled")).toBeDefined();
      vm.form.login_agreement_documents = [
        { id: " Terms ", title: " Terms ", content_md: " # Terms " },
        { id: "", title: "Privacy", content_md: " # Privacy " },
        { id: "", title: "", content_md: "" },
      ];
      await nextTick();
      vm.form.login_agreement_documents[1].id = "terms";
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).not.toHaveBeenCalled();
      expect(showError).toHaveBeenCalledWith("登录条款文档路由不能重复：/legal/terms");
      vm.form.login_agreement_documents[1].id = "privacy";
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
        login_agreement_mode: "modal",
        login_agreement_documents: [
          { id: "terms", title: "Terms", content_md: "# Terms" },
          { id: "privacy", title: "Privacy", content_md: "# Privacy" },
        ],
      }));
      vm.removeLoginAgreementDocument(0);
      expect(vm.form.login_agreement_documents).toHaveLength(1);
      vm.form.login_agreement_documents.push({ id: "", title: "Fallback", content_md: "" });
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings.mock.calls.at(-1)![0].login_agreement_documents[1].id).toBe("fallback");
    } finally { wrapper.unmount(); }
  });

  it("loads only active subscription groups and assigns each available group once to global and source defaults", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, default_subscriptions: [{ group_id: 1, validity_days: 30 }] });
    getGroups.mockResolvedValue([
      { id: 1, name: "Pro", status: "active", subscription_type: "subscription" },
      { id: 2, name: "Team", status: "active", subscription_type: "subscription" },
      { id: 3, name: "Inactive", status: "inactive", subscription_type: "subscription" },
      { id: 4, name: "Standard", status: "active", subscription_type: "standard" },
    ]);
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      expect(vm.subscriptionGroups.map((group: any) => group.id)).toEqual([1, 2]);
      await openUsersTab(wrapper);
      expect(wrapper.get(".default-sub-group-select").exists()).toBe(true);
      vm.addDefaultSubscription();
      vm.addDefaultSubscription();
      expect(vm.form.default_subscriptions).toEqual([{ group_id: 1, validity_days: 30 }, { group_id: 2, validity_days: 30 }]);
      vm.addAuthSourceDefaultSubscription("email");
      expect(vm.authSourceDefaults.email.subscriptions).toEqual([{ group_id: 1, validity_days: 30 }]);
      vm.addAuthSourceDefaultSubscription("email");
      expect(vm.authSourceDefaults.email.subscriptions.map((item: any) => item.group_id)).toEqual([1, 2]);
      vm.removeDefaultSubscription(0);
      vm.removeAuthSourceDefaultSubscription("email", 0);
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
        default_subscriptions: [{ group_id: 2, validity_days: 30 }],
        auth_source_default_email_subscriptions: [{ group_id: 2, validity_days: 30 }],
      }));
    } finally { wrapper.unmount(); }
  });

  it("keeps admin API key state intact on cancelled or failed writes and clears it only after confirmed deletion", async () => {
    getAdminApiKey.mockResolvedValue({ exists: true, masked_key: "sk-old...1234" });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      await flushPromises();
      await openSecurityTab(wrapper);
      expect(wrapper.text()).toContain("sk-old...1234");
      await vm.regenerateAdminApiKey();
      await vm.deleteAdminApiKey();
      expect(regenerateAdminApiKey).not.toHaveBeenCalled();
      expect(deleteAdminApiKey).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      regenerateAdminApiKey.mockRejectedValueOnce(new Error("denied"));
      await vm.regenerateAdminApiKey();
      expect(vm.adminApiKeyExists).toBe(true);
      expect(vm.adminApiKeyMasked).toBe("sk-old...1234");
      expect(vm.newAdminApiKey).toBe("");
      expect(vm.adminApiKeyOperating).toBe(false);
      deleteAdminApiKey.mockRejectedValueOnce(new Error("denied"));
      await vm.deleteAdminApiKey();
      expect(vm.adminApiKeyExists).toBe(true);
      expect(vm.newAdminApiKey).toBe("");
      expect(vm.adminApiKeyOperating).toBe(false);
    } finally { confirm.mockRestore(); wrapper.unmount(); }
  });

  it("displays and copies a regenerated key, then removes the secret after confirmed deletion", async () => {
    getAdminApiKey.mockResolvedValue({ exists: true, masked_key: "sk-old...1234" });
    regenerateAdminApiKey.mockResolvedValue({ key: "sk-new-secret-5678" });
    deleteAdminApiKey.mockResolvedValue({});
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openSecurityTab(wrapper);
      await vm.regenerateAdminApiKey();
      expect(vm.adminApiKeyMasked).toBe("sk-new-sec...5678");
      expect(wrapper.text()).toContain("sk-new-secret-5678");
      vm.copyNewKey();
      await flushPromises();
      expect(writeText).toHaveBeenCalledWith("sk-new-secret-5678");
      writeText.mockRejectedValueOnce(new Error("clipboard denied"));
      vm.copyNewKey();
      await flushPromises();
      expect(showError).toHaveBeenLastCalledWith("common.copyFailed");
      await vm.deleteAdminApiKey();
      expect(vm.adminApiKeyExists).toBe(false);
      expect(vm.adminApiKeyMasked).toBe("");
      expect(vm.newAdminApiKey).toBe("");
      expect(wrapper.text()).not.toContain("sk-new-secret-5678");
      await vm.regenerateAdminApiKey();
      expect(regenerateAdminApiKey).toHaveBeenCalledOnce();
    } finally { confirm.mockRestore(); wrapper.unmount(); }
  });

  it("tests SMTP and sends email with only explicitly edited passwords, recovering from failures", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, email_verify_enabled: true, smtp_host: "smtp.example.test", smtp_port: 2525, smtp_username: "mailer", smtp_password_configured: true, smtp_from_email: "noreply@example.test", smtp_from_name: "Sub2API" });
    let resolveSmtp!: (value: { message: string }) => void;
    testSmtpConnection.mockReturnValueOnce(new Promise(resolve => { resolveSmtp = resolve; }));
    testSmtpConnection.mockRejectedValueOnce(new Error("connection refused"));
    sendTestEmail.mockRejectedValueOnce(new Error("recipient rejected"));
    sendTestEmail.mockResolvedValueOnce({ message: "Delivered" });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await wrapper.get("#settings-tab-email").trigger("click");
      const testButton = wrapper.findAll("button").find(button => button.text().includes("admin.settings.smtp.testConnection"))!;
      await testButton.trigger("click");
      expect(testButton.attributes("disabled")).toBeDefined();
      expect(testSmtpConnection).toHaveBeenLastCalledWith({ smtp_host: "smtp.example.test", smtp_port: 2525, smtp_username: "mailer", smtp_password: "", smtp_use_tls: true });
      resolveSmtp({ message: "SMTP ready" });
      await flushPromises();
      expect(showSuccess).toHaveBeenLastCalledWith("SMTP ready");
      await vm.testSmtpConnection();
      expect(showError).toHaveBeenLastCalledWith("error");
      expect(vm.testingSmtp).toBe(false);
      await vm.sendTestEmail();
      expect(sendTestEmail).not.toHaveBeenCalled();
      vm.testEmailAddress = "admin@example.test";
      await vm.sendTestEmail();
      expect(sendTestEmail).toHaveBeenLastCalledWith(expect.objectContaining({ email: "admin@example.test", smtp_password: "" }));
      expect(vm.sendingTestEmail).toBe(false);
      vm.smtpPasswordManuallyEdited = true;
      vm.form.smtp_password = "replacement";
      await vm.sendTestEmail();
      expect(sendTestEmail).toHaveBeenLastCalledWith(expect.objectContaining({ smtp_password: "replacement" }));
      expect(showSuccess).toHaveBeenLastCalledWith("Delivered");
    } finally { wrapper.unmount(); }
  });

  it("saves gateway cooldowns independently and preserves rejected drafts for retry", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      vm.overloadCooldownForm.cooldown_minutes = 25;
      updateOverloadCooldownSettings.mockRejectedValueOnce(new Error("rejected"));
      await vm.saveOverloadCooldownSettings();
      expect(vm.overloadCooldownForm.cooldown_minutes).toBe(25);
      expect(vm.overloadCooldownSaving).toBe(false);
      expect(updateRateLimit429CooldownSettings).not.toHaveBeenCalled();
      expect(showError).toHaveBeenLastCalledWith("error");
      await vm.saveOverloadCooldownSettings();
      expect(updateOverloadCooldownSettings).toHaveBeenLastCalledWith({ enabled: true, cooldown_minutes: 25 });
      vm.rateLimit429CooldownForm.enabled = false;
      await vm.saveRateLimit429CooldownSettings();
      expect(updateRateLimit429CooldownSettings).toHaveBeenCalledWith({ enabled: false, cooldown_seconds: 5 });
      expect(showSuccess).toHaveBeenCalledTimes(2);
    } finally { wrapper.unmount(); }
  });

  it("keeps fail-safe gateway defaults when optional reads fail and retries stream writes", async () => {
    getOverloadCooldownSettings.mockRejectedValue(new Error("offline"));
    getRateLimit429CooldownSettings.mockRejectedValue(new Error("offline"));
    getStreamTimeoutSettings.mockRejectedValue(new Error("offline"));
    updateStreamTimeoutSettings.mockRejectedValueOnce(new Error("rejected"));
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      expect(vm.overloadCooldownLoading).toBe(false);
      expect(vm.rateLimit429CooldownLoading).toBe(false);
      expect(vm.streamTimeoutLoading).toBe(false);
      expect(vm.overloadCooldownForm).toEqual({ enabled: true, cooldown_minutes: 10 });
      expect(vm.rateLimit429CooldownForm).toEqual({ enabled: true, cooldown_seconds: 5 });
      expect(vm.streamTimeoutForm).toEqual({ enabled: true, action: "temp_unsched", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
      vm.streamTimeoutForm.action = "error";
      await vm.saveStreamTimeoutSettings();
      expect(vm.streamTimeoutForm.action).toBe("error");
      expect(vm.streamTimeoutSaving).toBe(false);
      await vm.saveStreamTimeoutSettings();
      expect(updateStreamTimeoutSettings).toHaveBeenLastCalledWith({ enabled: true, action: "error", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
      expect(showSuccess).toHaveBeenCalledWith("admin.settings.streamTimeout.saved");
    } finally { wrapper.unmount(); }
  });

  it("normalizes legacy rectifier patterns and preserves beta drafts when saving fails", async () => {
    getRectifierSettings.mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: true, apikey_signature_patterns: null });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      expect(vm.rectifierForm.apikey_signature_patterns).toEqual([]);
      vm.rectifierForm.apikey_signature_patterns = [" sk-* ", "", "  "];
      await vm.saveRectifierSettings();
      expect(updateRectifierSettings).toHaveBeenCalledWith({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: true, apikey_signature_patterns: [" sk-* "] });
      vm.betaPolicyForm.rules = [{ beta_token: "context-1m-2025-08-07", action: "pass", scope: "oauth", error_message: "No", model_whitelist: [" claude-opus-4-6 ", ""], fallback_action: "block", fallback_error_message: "Fallback" }];
      updateBetaPolicySettings.mockRejectedValueOnce(new Error("rejected"));
      await vm.saveBetaPolicySettings();
      expect(vm.betaPolicyForm.rules[0].model_whitelist).toEqual([" claude-opus-4-6 ", ""]);
      expect(vm.betaPolicySaving).toBe(false);
      updateBetaPolicySettings.mockResolvedValueOnce({ rules: [] });
      await vm.saveBetaPolicySettings();
      expect(updateBetaPolicySettings).toHaveBeenLastCalledWith({ rules: [{ beta_token: "context-1m-2025-08-07", action: "pass", scope: "oauth", error_message: "No", model_whitelist: [" claude-opus-4-6 "], fallback_action: "block", fallback_error_message: "Fallback" }] });
      expect(vm.betaPolicyForm.rules).toEqual([]);
      vm.betaPolicyForm.rules = [{ beta_token: "fast-mode-2026-02-01", action: "block", scope: "all", error_message: "No", model_whitelist: [], fallback_action: "filter", fallback_error_message: "Hidden" }];
      await vm.saveBetaPolicySettings();
      expect(updateBetaPolicySettings.mock.calls.at(-1)![0].rules[0].fallback_action).toBeUndefined();
      expect(updateBetaPolicySettings.mock.calls.at(-1)![0].rules[0].fallback_error_message).toBeUndefined();
    } finally { wrapper.unmount(); }
  });

  it("keeps web-search drafts after failed saves and normalizes numeric quotas on retry", async () => {
    getWebSearchEmulationConfig.mockRejectedValueOnce(new Error("offline"));
    updateWebSearchEmulationConfig.mockRejectedValueOnce(new Error("rejected"));
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      vm.webSearchConfig.providers = [{ type: "brave", api_key: " key ", quota_limit: "100", quota_used: 25, subscribed_at: "2026-01-02", proxy_url: " http://proxy.example.test:8080 " }];
      expect(await vm.saveWebSearchConfig()).toBe(false);
      expect(vm.webSearchConfig.providers[0].api_key).toBe(" key ");
      expect(vm.webSearchConfig.providers[0].quota_limit).toBe("100");
      updateWebSearchEmulationConfig.mockResolvedValueOnce({ enabled: true, providers: [] });
      expect(await vm.saveWebSearchConfig()).toBe(true);
      expect(updateWebSearchEmulationConfig).toHaveBeenLastCalledWith({ enabled: false, providers: [{ type: "brave", api_key: " key ", quota_limit: 100, quota_used: 25, subscribed_at: "2026-01-02", proxy_url: " http://proxy.example.test:8080 " }] });
      expect(showError).toHaveBeenLastCalledWith("error");
    } finally { wrapper.unmount(); }
  });

  it("surfaces provider reorder failures, reloads server order, and forbids an empty delete", async () => {
    getProviders.mockResolvedValue({ data: [{ id: 9, name: "Provider", enabled: true, supported_types: ["alipay"], sort_order: 0 }] });
    updateProvider.mockRejectedValueOnce(new Error("rejected"));
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openPaymentTab(wrapper);
      await vm.handleReorderProviders([{ id: 9, sort_order: 4 }]);
      expect(getProviders).toHaveBeenCalledTimes(2);
      expect(showError).toHaveBeenCalledWith("error");
      expect(vm.providers[0].sort_order).toBe(0);
      await vm.handleDeleteProvider();
      expect(deleteProvider).not.toHaveBeenCalled();
      vm.confirmDeleteProvider({ id: 9 });
      deleteProvider.mockRejectedValueOnce(new Error("rejected"));
      await vm.handleDeleteProvider();
      expect(vm.showDeleteProviderDialog).toBe(true);
      expect(vm.deletingProviderId).toBe(9);
      deleteProvider.mockResolvedValueOnce({});
      await vm.handleDeleteProvider();
      expect(vm.showDeleteProviderDialog).toBe(false);
      expect(vm.deletingProviderId).toBeNull();
      expect(getProviders).toHaveBeenCalledTimes(3);
    } finally { wrapper.unmount(); }
  });

  it("discards stale affiliate search results and recovers from cancelled or failed resets", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    listAffiliateUsers.mockResolvedValue({ items: [], total: 0 });
    updateAffiliateUser.mockRejectedValueOnce(new Error("rejected"));
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openUsersTab(wrapper);
      vm.affiliateModal.open = true;
      vm.affiliateModal.userQuery = "old";
      let resolveOld!: (value: any[]) => void;
      lookupAffiliateUsers.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
      vm.onAffiliateUserSearchInput();
      await vi.advanceTimersByTimeAsync(300);
      vm.affiliateModal.userQuery = "new";
      lookupAffiliateUsers.mockResolvedValueOnce([{ id: 8, email: "new@example.test" }]);
      vm.onAffiliateUserSearchInput();
      await vi.advanceTimersByTimeAsync(300);
      resolveOld([{ id: 1, email: "old@example.test" }]);
      await flushPromises();
      expect(vm.affiliateModal.userResults).toEqual([{ id: 8, email: "new@example.test" }]);
      let rejectStale!: (reason: Error) => void;
      vm.affiliateModal.userQuery = "stale-error";
      lookupAffiliateUsers.mockReturnValueOnce(new Promise((_, reject) => { rejectStale = reject; }));
      vm.onAffiliateUserSearchInput();
      await vi.advanceTimersByTimeAsync(300);
      vm.affiliateModal.userQuery = "current";
      lookupAffiliateUsers.mockResolvedValueOnce([{ id: 9, email: "current@example.test" }]);
      vm.onAffiliateUserSearchInput();
      await vi.advanceTimersByTimeAsync(300);
      const errorsBeforeStaleFailure = showError.mock.calls.length;
      rejectStale(new Error("stale failure"));
      await flushPromises();
      expect(vm.affiliateModal.userResults).toEqual([{ id: 9, email: "current@example.test" }]);
      expect(showError).toHaveBeenCalledTimes(errorsBeforeStaleFailure);
      vm.selectAffiliateUser(vm.affiliateModal.userResults[0]);
      expect(vm.affiliateModal.selectedUser.id).toBe(9);
      vm.closeAffiliateModal();
      expect(vm.affiliateModal.open).toBe(false);
      vm.affiliateState.entries = [{ user_id: 9, email: "user@example.test", aff_code: "CODE", aff_rebate_rate_percent: 12 }];
      const reset = vi.fn().mockResolvedValue({});
      vm.openAffiliateConfirm("Reset", "Sure", "Reset", reset);
      const listCallsBeforeCancel = listAffiliateUsers.mock.calls.length;
      vm.cancelAffiliateConfirm();
      await vm.handleAffiliateConfirm();
      expect(reset).not.toHaveBeenCalled();
      expect(listAffiliateUsers).toHaveBeenCalledTimes(listCallsBeforeCancel);
      vm.openAffiliateConfirm("Clear", "Sure", "Clear", async () => updateAffiliateUser(9, { clear_rebate_rate: true }));
      await vm.handleAffiliateConfirm();
      expect(updateAffiliateUser).toHaveBeenCalledWith(9, { clear_rebate_rate: true });
      expect(vm.affiliateConfirmDialog.show).toBe(false);
      expect(showError).toHaveBeenLastCalledWith("error");
    } finally { vi.useRealTimers(); wrapper.unmount(); }
  });

  it("loads web-search providers when the proxy list fails and tolerates a missing config", async () => {
    getWebSearchEmulationConfig.mockResolvedValueOnce({
      enabled: true,
      providers: [{ type: "brave", api_key: "key", quota_limit: 100, quota_used: 5 }],
    });
    listProxies.mockRejectedValueOnce(new Error("proxy offline"));

    const wrapper = mountView();
    try {
      await flushPromises();
      const vm = wrapper.vm as any;
      expect(vm.webSearchConfig.enabled).toBe(true);
      expect(vm.webSearchConfig.providers).toHaveLength(1);
      expect(vm.webSearchProxies).toEqual([]);

      const testMock = vi.mocked(adminAPI.settings.testWebSearchEmulation);
      testMock.mockClear();
      vm.wsTestQuery = "   ";
      await vm.testWebSearchProvider();
      expect(testMock).toHaveBeenCalledWith(
        "admin.settings.webSearchEmulation.testDefaultQuery",
      );
      expect(vm.wsTestResult).toEqual({ success: true });

      await vm.resetWebSearchUsage(99);
      expect(vm.webSearchConfig.providers).toHaveLength(1);

      showError.mockClear();
      getWebSearchEmulationConfig.mockRejectedValueOnce({ status: 404 });
      await vm.loadWebSearchConfig();
      expect(showError).not.toHaveBeenCalled();

      getWebSearchEmulationConfig.mockRejectedValueOnce({ status: 500 });
      await vm.loadWebSearchConfig();
      expect(showError).toHaveBeenLastCalledWith("error");
    } finally {
      wrapper.unmount();
    }
  });

  it("filters blank quota notification emails and clears DingTalk internal-only flags when policy changes", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      account_quota_notify_enabled: true,
      account_quota_notify_emails: [
        { email: "ops@example.test", disabled: false, verified: true },
        { email: "   ", disabled: false, verified: true },
        { email: "", disabled: true, verified: false },
      ],
      dingtalk_connect_enabled: true,
      dingtalk_connect_corp_restriction_policy: "internal_only",
      dingtalk_connect_bypass_registration: true,
      dingtalk_connect_sync_corp_email: true,
      dingtalk_connect_sync_display_name: true,
      dingtalk_connect_sync_dept: true,
    });

    const wrapper = mountView();
    try {
      await flushPromises();
      const vm = wrapper.vm as any;
      expect(vm.form.dingtalk_connect_bypass_registration).toBe(true);

      await openSecurityTab(wrapper);
      const policyNone = wrapper.get('input[type="radio"][value="none"]');
      await policyNone.setValue();
      await nextTick();
      expect(vm.form.dingtalk_connect_corp_restriction_policy).toBe("none");
      expect(vm.form.dingtalk_connect_bypass_registration).toBe(false);
      expect(vm.form.dingtalk_connect_sync_corp_email).toBe(false);
      expect(vm.form.dingtalk_connect_sync_display_name).toBe(false);
      expect(vm.form.dingtalk_connect_sync_dept).toBe(false);

      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(updateSettings.mock.calls[0]?.[0]?.account_quota_notify_emails).toEqual([
        { email: "ops@example.test", disabled: false, verified: true },
      ]);
    } finally {
      wrapper.unmount();
    }
  });

  it("updates site billing mode flags together and submits the derived switches", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      subscription_enabled: true,
      payment_balance_disabled: false,
    });

    const wrapper = mountView();
    try {
      await flushPromises();
      const vm = wrapper.vm as any;
      await wrapper.get("#settings-tab-features").trigger("click");
      const billingSelect = wrapper
        .findAll("select")
        .find((select) =>
          select.findAll("option").some((option) => option.element.value === "subscription_only"),
        );
      expect(billingSelect).toBeDefined();

      await billingSelect!.setValue("subscription_only");
      await nextTick();
      expect(vm.form.subscription_enabled).toBe(true);
      expect(vm.form.payment_balance_disabled).toBe(true);

      await billingSelect!.setValue("recharge_only");
      await nextTick();
      expect(vm.form.subscription_enabled).toBe(false);
      expect(vm.form.payment_balance_disabled).toBe(false);

      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription_enabled: false,
          payment_balance_disabled: false,
        }),
      );
    } finally {
      wrapper.unmount();
    }
  });
});

describe("admin SettingsView email domain quota copy", () => {
  it("documents the email domain quota and empty-whitelist behavior in both locales", () => {
    expect(zhCommon.auth.emailDomainRegistrationLimit).toContain("主流邮箱");
    expect(zhCommon.auth.emailDomainRegistrationLimit).toContain("联系客服");
    expect(enCommon.auth.emailDomainRegistrationLimit).toContain("mainstream email");
    expect(enCommon.auth.emailDomainRegistrationLimit).toContain("contact support");

    // 白名单 hint 描述严格默认语义；额度语义移入独立开关的 hint。
    const zhWhitelistHint = zhSettings.settings.registration.emailSuffixWhitelistHint;
    const enWhitelistHint = enSettings.settings.registration.emailSuffixWhitelistHint;
    expect(zhWhitelistHint).toContain("留空则不限制");
    expect(enWhitelistHint).toContain("leave empty for no restriction");

    const zhQuotaHint = zhSettings.settings.registration.emailDomainQuotaHint;
    const enQuotaHint = enSettings.settings.registration.emailDomainQuotaHint;
    expect(zhQuotaHint).toContain("其他可注册主域名各限注册一个账户");
    expect(zhQuotaHint).toContain("关闭时非白名单域名直接拒绝");
    expect(enQuotaHint).toContain("one account");
    expect(enQuotaHint).toContain("When disabled");
  });
});

describe("admin SettingsView payment visible method controls", () => {
  beforeEach(() => {
    getOutboundIdentity.mockReset();
    updateOutboundIdentity.mockReset();
    let identityResponse = outboundIdentityFixture();
    getOutboundIdentity.mockImplementation(async () => identityResponse);
    updateOutboundIdentity.mockImplementation(async settings => {
      identityResponse = { ...identityResponse, settings };
      return identityResponse;
    });
    getSettings.mockReset();
    updateSettings.mockReset();
    getWebSearchEmulationConfig.mockReset();
    updateWebSearchEmulationConfig.mockReset();
    getAdminApiKey.mockReset();
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getOverloadCooldownSettings.mockReset();
    updateOverloadCooldownSettings.mockReset();
    getRateLimit429CooldownSettings.mockReset();
    updateRateLimit429CooldownSettings.mockReset();
    getStreamTimeoutSettings.mockReset();
    updateStreamTimeoutSettings.mockReset();
    getRectifierSettings.mockReset();
    updateRectifierSettings.mockReset();
    getBetaPolicySettings.mockReset();
    updateBetaPolicySettings.mockReset();
    getOllamaCloudUsageSettings.mockReset();
    updateOllamaCloudUsageSettings.mockReset();
    getGroups.mockReset();
    listProxies.mockReset();
    getProviders.mockReset();
    updateProvider.mockReset();
    createProvider.mockReset();
    deleteProvider.mockReset();
    fetchPublicSettings.mockReset();
    clearPublicSettingsCache.mockReset();
    adminSettingsFetch.mockReset();
    showError.mockReset();
    showSuccess.mockReset();
    localeRef.value = "zh-CN";

    getSettings.mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockImplementation(async (payload) => ({
      ...baseSettingsResponse,
      ...payload,
    }));
    getWebSearchEmulationConfig.mockResolvedValue({
      enabled: false,
      providers: [],
    });
    updateWebSearchEmulationConfig.mockResolvedValue({
      enabled: false,
      providers: [],
    });
    getAdminApiKey.mockResolvedValue({
      exists: false,
      masked_key: "",
    });
    getOverloadCooldownSettings.mockResolvedValue({
      enabled: true,
      cooldown_minutes: 10,
    });
    updateOverloadCooldownSettings.mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockResolvedValue({
      enabled: true,
      cooldown_seconds: 5,
    });
    updateRateLimit429CooldownSettings.mockImplementation(async (payload) => payload);
    getStreamTimeoutSettings.mockResolvedValue({
      enabled: true,
      action: "temp_unsched",
      temp_unsched_minutes: 5,
      threshold_count: 3,
      threshold_window_minutes: 10,
    });
    getRectifierSettings.mockResolvedValue({
      enabled: true,
      thinking_signature_enabled: true,
      thinking_budget_enabled: true,
      apikey_signature_enabled: false,
      apikey_signature_patterns: [],
    });
    getBetaPolicySettings.mockResolvedValue({
      rules: [],
    });
    updateBetaPolicySettings.mockImplementation(async payload => payload);
    getOllamaCloudUsageSettings.mockResolvedValue({
      enabled: false,
      interval_minutes: 60,
      debounce_minutes: 1,
    });
    updateOllamaCloudUsageSettings.mockImplementation(async (payload) => payload);
    getGroups.mockResolvedValue([]);
    listProxies.mockResolvedValue({
      items: [],
    });
    getProviders.mockResolvedValue({
      data: [],
    });
    fetchPublicSettings.mockResolvedValue(undefined);
    adminSettingsFetch.mockResolvedValue(undefined);
  });

  it.each([
    [undefined, "card"], ["list", "list"], ["card", "card"], ["both", "both"], ["invalid", "card"],
  ])("loads and saves independent catalog layouts (%s)", async (stored, expected) => {
    getSettings.mockResolvedValueOnce({ ...baseSettingsResponse, available_channels_layout: stored, model_plaza_layout: stored });
    const wrapper = mountView();
    try {
      await flushPromises();
      const channels = wrapper.get('#available-channels-layout');
      const plaza = wrapper.get('#model-plaza-layout');
      for (const select of [channels, plaza]) {
        expect((select.element as HTMLSelectElement).value).toBe(expected);
        expect(select.findAll('option').map(option => option.attributes('value'))).toEqual(['card', 'list', 'both']);
      }
      for (const [channelsLayout, plazaLayout] of [['list', 'both'], ['both', 'card'], ['card', 'list']]) {
        await channels.setValue(channelsLayout);
        await plaza.setValue(plazaLayout);
        await wrapper.get('form').trigger('submit.prevent');
        await flushPromises();
        expect(updateSettings.mock.calls.at(-1)![0]).toMatchObject({
          available_channels_layout: channelsLayout,
          model_plaza_layout: plazaLayout,
        });
        expect((channels.element as HTMLSelectElement).value).toBe(channelsLayout);
        expect((plaza.element as HTMLSelectElement).value).toBe(plazaLayout);
      }
    } finally {
      wrapper.unmount();
    }
  });

  it("keeps all security and gateway sections in the scroll area while tabs and saving remain outside", async () => {
    const wrapper = mountView(document.body);
    try {
      await flushPromises();
      const body = wrapper.get('[data-test="settings-body-scroll"]');
      expect(body.find('.settings-tabs-shell').exists()).toBe(false);
      expect(body.find('[data-test="settings-save-bar"]').exists()).toBe(false);
      expect(body.element.closest('form')).toBe(wrapper.get('form').element);
      const save = wrapper.get('[data-test="settings-save-bar"]');
      expect(save.element.closest('form')).toBe(wrapper.get('form').element);
      // jsdom's :scope selector includes descendants when they share the
      // scroll area's workspace-shell class. Keep ownership explicit.
      const visibleSections = () => body.findAll('div').filter(section =>
        section.element.parentElement === body.element && section.isVisible());
      await openSecurityTab(wrapper);
      const securitySections = visibleSections();
      expect(securitySections).toHaveLength(2);
        expect(securitySections[0].text()).toContain('adminAccessKeys.title');
        expect(securitySections[0].find('details').exists()).toBe(false);
      expect(securitySections[1].text()).toContain('admin.settings.registration.title');
      body.element.scrollTop = 300;
      await openGatewayTab(wrapper);
      expect(body.element.scrollTop).toBe(0);
      const gatewaySections = visibleSections();
      expect(gatewaySections).toHaveLength(2);
      expect(gatewaySections[0].text()).toContain('admin.settings.overloadCooldown.title');
      expect(gatewaySections[1].text()).toContain('admin.settings.claudeCode.title');
      await wrapper.get('#settings-tab-general').trigger('click');
      await wrapper.get('#settings-tab-gateway').trigger('click');
      expect(visibleSections()).toHaveLength(2);
      expect(updateSettings).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it.each(["v1", "v2", "v3"])("saves monitor mode %s and invalidates old public settings before refreshing", async (savedMode) => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, channel_monitor_enabled: true, channel_monitor_mode: "v1" });
    const wrapper = mountView();
    try {
      await flushPromises();
      const mode = wrapper.get('[data-testid="channel-monitor-mode"]');
      expect(mode.find('select').exists()).toBe(false);
      expect(mode.findAll('button')).toHaveLength(3);
      await mode.get(`[data-mode="${savedMode}"]`).trigger('click');
      expect(mode.get(`[data-mode="${savedMode}"]`).attributes('aria-pressed')).toBe('true');
      expect(mode.findAll('[aria-pressed="true"]')).toHaveLength(1);
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ channel_monitor_enabled: true, channel_monitor_mode: savedMode }));
      expect(clearPublicSettingsCache).toHaveBeenCalledOnce();
      expect(fetchPublicSettings).toHaveBeenCalledWith(true);
      expect(clearPublicSettingsCache.mock.invocationCallOrder[0]).toBeLessThan(fetchPublicSettings.mock.invocationCallOrder[0]);
    } finally { wrapper.unmount(); }
  });

  it('defaults V1 probe timeouts and saves a valid pair', async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, channel_monitor_enabled: true, channel_monitor_mode: 'v1' });
    const wrapper = mountView();
    try {
      await flushPromises();
      const header = wrapper.get<HTMLInputElement>('#channel-monitor-probe-header-timeout');
      const total = wrapper.get<HTMLInputElement>('#channel-monitor-probe-total-timeout');
      expect(header.element.value).toBe('30');
      expect(total.element.value).toBe('45');
      await header.setValue(60);
      await wrapper.get('form').trigger('submit.prevent');
      await flushPromises();
      expect(updateSettings).not.toHaveBeenCalled();

      await total.setValue(90);
      await wrapper.get('form').trigger('submit.prevent');
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
        channel_monitor_probe_response_header_timeout_seconds: 60,
        channel_monitor_probe_total_timeout_seconds: 90,
      }));
    } finally { wrapper.unmount(); }
  });

  it('uses stored V1 probe timeouts for V3 with active probes enabled', async () => {
    getSettings.mockResolvedValue({
      ...baseSettingsResponse,
      channel_monitor_enabled: true,
      channel_monitor_mode: 'v3',
      channel_monitor_v1_enabled: true,
      channel_monitor_probe_response_header_timeout_seconds: 75,
      channel_monitor_probe_total_timeout_seconds: 100,
    });
    const wrapper = mountView();
    try {
      await flushPromises();
      expect(wrapper.get<HTMLInputElement>('#channel-monitor-probe-header-timeout').element.value).toBe('75');
      expect(wrapper.get<HTMLInputElement>('#channel-monitor-probe-total-timeout').element.value).toBe('100');
      await wrapper.get('[data-mode="v2"]').trigger('click');
      expect(wrapper.find('#channel-monitor-probe-total-timeout').exists()).toBe(false);
      await wrapper.get('form').trigger('submit.prevent');
      await flushPromises();
      expect(updateSettings.mock.calls[0][0].channel_monitor_probe_total_timeout_seconds).toBeUndefined();
    } finally { wrapper.unmount(); }
  });

  it("keeps manual Codex version controls without automatic synchronization or retired submitted fields", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse,
      openai_codex_client_version: "", openai_codex_client_version_effective: "0.165.0", openai_codex_client_version_source: "compiled",
      openai_codex_client_version_synced: "9.9.9", openai_codex_version_auto_sync_enabled: true,
    });
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      expect(wrapper.text()).toContain("0.165.0");
      expect(wrapper.text()).not.toContain("9.9.9");
      expect(wrapper.text()).not.toContain("openaiCodexVersionAutoSync");
      expect(wrapper.text()).not.toContain("openaiCodexVersionSyncNow");
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      const submitted = updateSettings.mock.calls[0][0];
      expect(submitted.openai_codex_client_version).toBe("");
      expect(submitted).not.toHaveProperty("openai_codex_client_version_synced");
      expect(submitted).not.toHaveProperty("openai_codex_version_auto_sync_enabled");
    } finally { wrapper.unmount(); }
  });

  it("loads and saves the safety notice switch independently of the Codex transport switches", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, openai_codex_safety_buffering_suppressed: true });
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      const suppression = wrapper.get('[data-testid="codex-safety-buffering-suppressed"]');
      expect((suppression.element as HTMLInputElement).checked).toBe(true);
      await suppression.setValue(false);
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({
        openai_codex_safety_buffering_suppressed: false,
        openai_codex_ws_enabled: true,
        openai_codex_http_ws_enabled: false,
      }));
      await suppression.setValue(true);
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ openai_codex_safety_buffering_suppressed: true }));
    } finally { wrapper.unmount(); }
  });

  it("keeps the upstream error catalog inside the configuration dialog", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      const panel = wrapper.get('[data-testid="codex-error-messages-panel"]');
      // The page stays compact: the catalog table only exists after opening the dialog.
      expect(panel.find('[data-testid="codex-error-messages-save"]').exists()).toBe(false);
      expect(panel.findAll("tr.record-row-parent")).toHaveLength(0);
      await panel.get('[data-testid="codex-error-messages-open"]').trigger("click");
      expect(panel.find('[data-testid="codex-error-messages-save"]').exists()).toBe(true);
      expect(panel.findAll("tr.record-row-parent").length).toBeGreaterThan(0);
    } finally { wrapper.unmount(); }
  });

  it("loads the upstream error message catalog and saves its custom-mode switch through the dedicated API", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      expect(getCodexErrorMessages).toHaveBeenCalled();
      await wrapper.get('[data-testid="codex-error-messages-open"]').trigger("click");
      const panel = wrapper.get('[data-testid="codex-error-messages-panel"]');
      expect(panel.text()).toContain("当前请求受到频率限制，请稍后再试。");
      const toggle = wrapper.get('[data-testid="codex-error-messages-custom-enabled"]');
      await toggle.setValue(true);
      await wrapper.get('[data-testid="codex-error-messages-save"]').trigger("click");
      await flushPromises();
      expect(patchCodexErrorMessages).toHaveBeenCalledWith({
        revision: "r1",
        custom_enabled: true,
        changes: {},
      });
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings.mock.calls.at(-1)![0]).not.toHaveProperty("openai_error_messages_normalized");
    } finally { wrapper.unmount(); }
  });

  it("filters eligible switch drafts and saves a switch without enabling custom text", async () => {
    patchCodexErrorMessages.mockResolvedValueOnce({
      ...codexErrorFixture,
      revision: "r2",
      items: [{ ...codexErrorFixture.items[0], auto_switch: true }, codexErrorFixture.items[1]],
    });
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await wrapper.get('[data-testid="codex-error-messages-open"]').trigger("click");
      const panel = wrapper.get('[data-testid="codex-error-messages-panel"]');
      const rows = panel.findAll("tr.record-row-parent");
      await rows[1]!.get("button").trigger("click");
      expect(panel.find('[data-testid="codex-auto-switch"]').exists()).toBe(false);
      await rows[0]!.get("button").trigger("click");
      await panel.get('[data-testid="codex-auto-switch"]').setValue(true);
      await panel.findAll("button").find(button => button.text() === "admin.settings.gatewayForwarding.codexErrorMessages.apply")!.trigger("click");
      await panel.get('[data-testid="codex-only-auto-switch"]').setValue(true);
      expect(panel.findAll("tr.record-row-parent")).toHaveLength(1);
      expect(panel.text()).toContain("rate_limit_exceeded");
      await panel.get('[data-testid="codex-error-messages-save"]').trigger("click");
      await flushPromises();
      expect(patchCodexErrorMessages).toHaveBeenCalledWith({
        revision: "r1", custom_enabled: false, changes: {}, auto_switch: { rate_limit_exceeded: true },
      });
      const save = panel.get('[data-testid="codex-error-messages-save"]');
      expect(save.attributes("disabled")).toBeDefined();
      await panel.get("tr.record-row-parent button").trigger("click");
      await panel.get('[data-testid="codex-auto-switch"]').setValue(false);
      await panel.findAll("button").find(button => button.text() === "admin.settings.gatewayForwarding.codexErrorMessages.apply")!.trigger("click");
      expect(panel.findAll("tr.record-row-parent")).toHaveLength(0);
      patchCodexErrorMessages.mockRejectedValueOnce({ status: 409 });
      await save.trigger("click");
      await flushPromises();
      expect(patchCodexErrorMessages).toHaveBeenLastCalledWith({
        revision: "r2", custom_enabled: false, changes: {}, auto_switch: { rate_limit_exceeded: false },
      });
      expect(panel.get('[data-testid="codex-error-messages-conflict"]').exists()).toBe(true);
      expect(panel.findAll("tr.record-row-parent")).toHaveLength(0);
    } finally { wrapper.unmount(); }
  });

  it("saves and enables a default-mode text edit in one revisioned PATCH", async () => {
    patchCodexErrorMessages.mockResolvedValueOnce({
      revision: "r2",
      custom_enabled: true,
      items: [
        { key: "rate_limit_exceeded", auto_switch_allowed: true, auto_switch: false, group: "service", public_code: "rate_limit_exceeded", default_message: "当前请求受到频率限制，请稍后再试。", custom_message: "自定义限流提示", effective_message: "自定义限流提示" },
        { key: "output_length_limit", auto_switch_allowed: false, auto_switch: false, group: "media", public_code: null, default_message: "输出已达到长度上限，可缩小请求范围或调整输出上限。", custom_message: null, effective_message: "输出已达到长度上限，可缩小请求范围或调整输出上限。" },
      ],
    });
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await wrapper.get('[data-testid="codex-error-messages-open"]').trigger("click");
      const panel = wrapper.get('[data-testid="codex-error-messages-panel"]');
      const rows = panel.findAll("tr.record-row-parent");
      await rows[0]!.findAll("button")[0]!.trigger("click");
      await panel.get('[data-testid="codex-error-messages-editor"]').setValue("自定义限流提示");
      const apply = panel.findAll("button").find(button => button.text() === "admin.settings.gatewayForwarding.codexErrorMessages.apply");
      expect(apply).toBeTruthy();
      await apply!.trigger("click");
      const save = wrapper.get('[data-testid="codex-error-messages-save"]');
      expect(save.text()).toContain("admin.settings.gatewayForwarding.codexErrorMessages.saveAndEnable");
      await save.trigger("click");
      await flushPromises();
      expect(patchCodexErrorMessages).toHaveBeenCalledWith({
        revision: "r1",
        custom_enabled: true,
        changes: { rate_limit_exceeded: "自定义限流提示" },
      });
    } finally { wrapper.unmount(); }
  });

  it("keeps the draft and exposes the conflict reload action on a normalized 409", async () => {
    patchCodexErrorMessages.mockRejectedValueOnce({ status: 409 });
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await wrapper.get('[data-testid="codex-error-messages-open"]').trigger("click");
      const panel = wrapper.get('[data-testid="codex-error-messages-panel"]');
      const rows = panel.findAll("tr.record-row-parent");
      await rows[0]!.findAll("button")[0]!.trigger("click");
      await panel.get('[data-testid="codex-error-messages-editor"]').setValue("保留的草稿");
      const apply = panel.findAll("button").find(button => button.text() === "admin.settings.gatewayForwarding.codexErrorMessages.apply");
      await apply!.trigger("click");
      await wrapper.get('[data-testid="codex-error-messages-save"]').trigger("click");
      await flushPromises();
      const conflict = panel.get('[data-testid="codex-error-messages-conflict"]');
      expect(conflict.exists()).toBe(true);
      expect(panel.get('[data-testid="codex-error-messages-conflict-reload"]').exists()).toBe(true);
      expect(panel.text()).toContain("admin.settings.gatewayForwarding.codexErrorMessages.customDraft");
      expect(showSuccess).not.toHaveBeenCalledWith("admin.settings.gatewayForwarding.codexErrorMessages.save");
    } finally { wrapper.unmount(); }
  });

  it("counts Unicode code points instead of UTF-16 units in the message editor", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await wrapper.get('[data-testid="codex-error-messages-open"]').trigger("click");
      const panel = wrapper.get('[data-testid="codex-error-messages-panel"]');
      const rows = panel.findAll("tr.record-row-parent");
      await rows[0]!.findAll("button")[0]!.trigger("click");
      const editor = panel.get('[data-testid="codex-error-messages-editor"]');
      const apply = () => panel.findAll("button").find(button => button.text() === "admin.settings.gatewayForwarding.codexErrorMessages.apply")!;
      await editor.setValue("😀".repeat(501));
      await apply().trigger("click");
      expect(panel.text()).toContain("admin.settings.gatewayForwarding.codexErrorMessages.limitExceeded");
      await editor.setValue("😀".repeat(500));
      await apply().trigger("click");
      expect(panel.text()).toContain("admin.settings.gatewayForwarding.codexErrorMessages.customDraft");
    } finally { wrapper.unmount(); }
  });

  it("saves Codex transport switches independently and disables HTTP preference while upstream WS is off", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openIdentityTab(wrapper);
    const upstream = wrapper.get('[data-testid="codex-upstream-ws"]');
    const http = wrapper.get('[data-testid="codex-http-ws"]');
    await http.setValue(true);
    await upstream.setValue(false);
    expect(http.attributes("disabled")).toBeDefined();
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();
    expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
      openai_codex_ws_enabled: false,
      openai_codex_http_ws_enabled: true,
    }));
    wrapper.unmount();
  });

  it("loads and saves V3 monitor mode without converting it to V1 or V2", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, channel_monitor_enabled: true, channel_monitor_mode: "v3" });
    const wrapper = mountView();
    try {
      await flushPromises();
      const mode = wrapper.get('[data-testid="channel-monitor-mode"]');
      expect(mode.get('[data-mode="v3"]').attributes('aria-pressed')).toBe('true');
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ channel_monitor_enabled: true, channel_monitor_mode: "v3" }));
      expect(mode.get('[data-mode="v3"]').attributes('aria-pressed')).toBe('true');
    } finally { wrapper.unmount(); }
  });

  it("allows switching an existing V2 configuration to V3", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, channel_monitor_enabled: true, channel_monitor_mode: "v2" });
    const wrapper = mountView();
    try {
      await flushPromises();
      const mode = wrapper.get('[data-testid="channel-monitor-mode"]');
      expect(mode.get('[data-mode="v2"]').attributes('aria-pressed')).toBe('true');
      await mode.get('[data-mode="v3"]').trigger('click');
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ channel_monitor_mode: "v3" }));
    } finally { wrapper.unmount(); }
  });

  it("saves pending identity edits after switching settings tabs", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await editClaudeIdentityVersion(wrapper, "3.9.1");
      await openGatewayTab(wrapper);
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateOutboundIdentity).toHaveBeenCalledWith(expect.objectContaining({ profiles: expect.objectContaining({ claude: expect.objectContaining({ version: "3.9.1" }) }) }));
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(showSuccess).toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it("keeps pending identity edits after a failed cross-tab save and retries them", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await editClaudeIdentityVersion(wrapper, "3.9.1");
      await openGatewayTab(wrapper);
      updateOutboundIdentity.mockRejectedValueOnce(new Error("identity save failed"));
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(showSuccess).not.toHaveBeenCalled();
      expect(showError).toHaveBeenCalled();
      expect(updateSettings).not.toHaveBeenCalled();
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateOutboundIdentity).toHaveBeenCalledTimes(2);
      expect(updateOutboundIdentity.mock.calls[1][0].profiles.claude.version).toBe("3.9.1");
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(showSuccess).toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it("does not rewrite unchanged identity settings after visiting the identity tab", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      await openIdentityTab(wrapper);
      await openGatewayTab(wrapper);
      await wrapper.find("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(updateOutboundIdentity).not.toHaveBeenCalled();
      expect(showSuccess).toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it("loads and saves the open button visibility for each custom menu", async () => {
    const menuItems = [
      { id: "docs", label: "Docs", url: "https://example.com/docs", icon_svg: "", visibility: "user", sort_order: 0 },
      { id: "help", label: "Help", url: "https://example.com/help", icon_svg: "", visibility: "user", sort_order: 1, hide_open_button: true },
    ];
    getSettings.mockResolvedValue({ ...baseSettingsResponse, custom_menu_items: menuItems });
    const wrapper = mountView();
    await flushPromises();

    const toggles = wrapper.findAll<HTMLInputElement>('[data-testid="custom-menu-hide-open-button"]');
    expect(toggles.map(toggle => toggle.element.checked)).toEqual([false, true]);
    await toggles[0].setValue(true);
    await toggles[1].setValue(false);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
      custom_menu_items: [
        { ...menuItems[0], hide_open_button: true },
        { ...menuItems[1], hide_open_button: false },
      ],
    }));
    wrapper.unmount();
  });

  it("submits the compact home page toggle", async () => {
    const wrapper = mountView();
    await flushPromises();

    const toggle = wrapper.get('[data-testid="compact-home-toggle"]');
    expect((toggle.element as HTMLInputElement).checked).toBe(false);

    await toggle.setValue(true);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ compact_home_enabled: true }),
    );
  });

  it("loads and saves platform pricing fallbacks without changing routing fallbacks", async () => {
    const saved = { ...baseSettingsResponse.pricing_fallback_models, command_code: 'gpt-6.1-terra' };
    getSettings.mockResolvedValue({
      ...baseSettingsResponse,
      pricing_fallback_models: saved,
      enable_model_fallback: false,
      fallback_model_openai: 'gpt-4o',
    });
    const wrapper = mountView();
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      const editor = wrapper.findComponent(PlatformPricingFallbackSettings);
      expect(editor.props('modelValue')).toEqual(saved);
      expect(editor.props('disabled')).toBe(false);

      const edited = { ...saved, openai: '', cline: 'claude-opus-4-8' };
      editor.vm.$emit('update:modelValue', edited);
      await wrapper.find('form').trigger('submit.prevent');
      await flushPromises();

      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
        pricing_fallback_models: edited,
        enable_model_fallback: false,
        fallback_model_openai: 'gpt-4o',
      }));
      expect(editor.props('modelValue')).toEqual(edited);
      expect(saved.openai).toBe('gpt-6.1-sol');
    } finally { wrapper.unmount(); }
  });

  it("resets pricing fallback defaults with an empty map and displays the server defaults after saving", async () => {
    updateSettings.mockImplementation(async payload => ({
      ...baseSettingsResponse,
      ...payload,
      pricing_fallback_models: baseSettingsResponse.pricing_fallback_models,
    }));
    const wrapper = mountView();
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      await wrapper.get('[data-testid="pricing-fallback-restore"]').trigger('click');
      await wrapper.find('form').trigger('submit.prevent');
      await flushPromises();

      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ pricing_fallback_models: {} }));
      expect(wrapper.findComponent(PlatformPricingFallbackSettings).props('modelValue'))
        .toEqual(baseSettingsResponse.pricing_fallback_models);
    } finally { wrapper.unmount(); }
  });

  it("omits an unavailable pricing fallback field instead of resetting persisted defaults on an unrelated save", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, pricing_fallback_models: undefined });
    const wrapper = mountView();
    try {
      await flushPromises();
      expect(wrapper.findComponent(PlatformPricingFallbackSettings).props('disabled')).toBe(true);
      await wrapper.find('form').trigger('submit.prevent');
      await flushPromises();

      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(updateSettings.mock.calls[0][0].pricing_fallback_models).toBeUndefined();
    } finally { wrapper.unmount(); }
  });

  it("retains a rejected pricing fallback draft so the administrator can correct its SKU", async () => {
    updateSettings.mockRejectedValue(new Error('Pricing SKU has no system price'));
    const wrapper = mountView();
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      const editor = wrapper.findComponent(PlatformPricingFallbackSettings);
      const draft = { ...baseSettingsResponse.pricing_fallback_models, command_code: 'unpriced-custom-sku' };
      editor.vm.$emit('update:modelValue', draft);
      await wrapper.find('form').trigger('submit.prevent');
      await flushPromises();

      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ pricing_fallback_models: draft }));
      expect(showError).toHaveBeenCalledWith('error');
      expect(showSuccess).not.toHaveBeenCalled();
      expect(editor.props('modelValue')).toEqual(draft);
      expect(editor.props('disabled')).toBe(false);
    } finally { wrapper.unmount(); }
  });

	it("loads and submits the consecutive client disconnect ban settings", async () => {
		const wrapper = mountView();
		await flushPromises();

		const toggle = wrapper.get('[data-testid="client-disconnect-ban-toggle"]');
		expect((toggle.element as HTMLInputElement).checked).toBe(true);
		const threshold = wrapper.get('[data-testid="client-disconnect-ban-threshold"]');
		expect((threshold.element as HTMLInputElement).value).toBe("10");

		await threshold.setValue("25");
		await wrapper.find("form").trigger("submit.prevent");
		await flushPromises();

		expect(updateSettings).toHaveBeenCalledWith(
			expect.objectContaining({
				client_disconnect_consecutive_ban_enabled: true,
				client_disconnect_consecutive_ban_threshold: 25,
			}),
		);
	});

  it("renders panel rate limit card and saves settings", async () => {
    getPanelRateLimitSettings.mockClear();
    updatePanelRateLimitSettings.mockClear();
    getPanelRateLimitSettings.mockResolvedValue({
      enabled: true,
      user_rpm: 240,
      heavy_rpm: 60,
      exempt_admin: true,
      public_ip_rpm: 300,
    });
    updatePanelRateLimitSettings.mockImplementation(async (payload) => payload);

    const wrapper = mountView();
    await flushPromises();

    expect(getPanelRateLimitSettings).toHaveBeenCalled();
    expect(wrapper.text()).toContain("admin.settings.panelRateLimit.title");
    expect(wrapper.text()).toContain("admin.settings.panelRateLimit.proxySafeNote");

    const userRpmInput = wrapper.find('[data-testid="panel-rate-limit-user-rpm"]');
    expect(userRpmInput.exists()).toBe(true);
    await userRpmInput.setValue("120");

    const saveButton = wrapper.find('[data-testid="panel-rate-limit-save"]');
    expect(saveButton.exists()).toBe(true);
    await saveButton.trigger("click");
    await flushPromises();

    expect(updatePanelRateLimitSettings).toHaveBeenCalledWith({
      enabled: true,
      user_rpm: 120,
      heavy_rpm: 60,
      exempt_admin: true,
      public_ip_rpm: 300,
    });
    expect(showSuccess).toHaveBeenCalled();
  });

  it("does not render legacy visible payment method controls", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openPaymentTab(wrapper);

    expect(wrapper.text()).not.toContain("可见方式");
    expect(wrapper.text()).not.toContain("支付来源");
  });

  it("does not replay stale security switches when saving another tab", async () => {
    getSettings.mockResolvedValue({
      ...baseSettingsResponse,
      step_up_enabled: false,
      session_binding_enabled: false,
    });
    const wrapper = mountView();
    await flushPromises();

    // Another admin changed these after the page loaded. Model a partial PUT.
    const current = {
      ...baseSettingsResponse,
      totp_enabled: true,
      step_up_enabled: true,
      session_binding_enabled: true,
      passkey_enabled: false,
    };
    updateSettings.mockImplementation(async (payload) => ({ ...current, ...payload }));
    await wrapper.get('[data-testid="compact-home-toggle"]').setValue(true);
    await wrapper.get("form").trigger("submit.prevent");
    await flushPromises();

    await openSecurityTab(wrapper);
    expect(wrapper.get<HTMLInputElement>('[data-testid="totp-toggle"]').element.checked).toBe(true);
    expect(wrapper.get<HTMLInputElement>('[data-testid="step-up-toggle"]').element.checked).toBe(true);
    await wrapper.get('[data-testid="compact-home-toggle"]').setValue(false);
    await wrapper.get("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings.mock.calls.map(([payload]) => payload.compact_home_enabled)).toEqual([
      true, false,
    ]);
    for (const [payload] of updateSettings.mock.calls) {
      expect(payload).not.toHaveProperty("totp_enabled");
      expect(payload).not.toHaveProperty("step_up_enabled");
      expect(payload).not.toHaveProperty("passkey_enabled");
      expect(payload).not.toHaveProperty("session_binding_enabled");
    }
  });

  it("keeps an explicit step-up disable across verification without replaying TOTP", async () => {
    getSettings.mockResolvedValue({
      ...baseSettingsResponse,
      step_up_enabled: true,
      totp_enabled: true,
      totp_encryption_key_configured: true,
    });
    const wrapper = mountView();
    await flushPromises();
    await openSecurityTab(wrapper);
    const totp = wrapper.get('[data-testid="totp-toggle"]');
    await totp.setValue(false);
    await totp.setValue(true);
    await wrapper.get('[data-testid="step-up-toggle"]').setValue(false);
    updateSettings.mockRejectedValueOnce({ reason: "STEP_UP_REQUIRED" });
    await wrapper.get("form").trigger("submit.prevent");
    await flushPromises();
    expect(updateSettings).toHaveBeenCalledTimes(1);
    // AdminAccessKeysSettings mounts its own TOTP dialog before the view's controller.
    const prompt = wrapper.findAllComponents(TotpStepUpDialog).at(-1)!.props("controller");
    expect(prompt.visible.value).toBe(true);
    prompt.onVerified();
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(2);
    for (const [payload] of updateSettings.mock.calls) {
      expect(payload.step_up_enabled).toBe(false);
      expect(payload).not.toHaveProperty("totp_enabled");
    }
  });

  it("retries explicit TOTP edits after a failed save and clears them only on success", async () => {
    getSettings.mockResolvedValue({ ...baseSettingsResponse, totp_encryption_key_configured: true });
    const wrapper = mountView();
    await flushPromises();
    await openSecurityTab(wrapper);
    await wrapper.get('[data-testid="totp-toggle"]').setValue(true);
    updateSettings.mockRejectedValueOnce(new Error("save failed"));
    for (let i = 0; i < 3; i++) {
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
    }
    expect(updateSettings.mock.calls.map(([payload]) => payload.totp_enabled)).toEqual([
      true, true, undefined,
    ]);
  });

  it("shows valid passkey RP configuration and persists the sign-in toggle", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    const settings = wrapper.get('[data-testid="passkey-settings"]');
    const toggle = settings.get('[data-testid="passkey-toggle"]');
    expect(toggle.attributes("disabled")).toBeUndefined();
    expect(settings.text()).toContain("sub3.nebula-spaces.com");
    expect(settings.text()).toContain("https://sub3.nebula-spaces.com");
    expect(settings.text()).not.toContain("webauthn.enabled");

    await toggle.setValue(false);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ passkey_enabled: false }),
    );
  });

  it("人机验证切换到腾讯天御并保存四项配置", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openSecurityTab(wrapper);

    const masterToggle = wrapper.get('[data-testid="captcha-enabled-toggle"]');
    await masterToggle.setValue(true);
    // 默认选中 Turnstile
    expect(wrapper.text()).toContain("admin.settings.turnstile.siteKey");

    await wrapper.get('[data-testid="captcha-provider-tencent"]').trigger("click");
    await flushPromises();

    const card = wrapper
      .findAll(".card")
      .find((node) => node.text().includes("admin.settings.captcha.title"));
    expect(card).toBeDefined();
    expect(card!.text()).not.toContain("admin.settings.turnstile.siteKey");
    expect(card!.get('a[href="https://console.cloud.tencent.com/captcha"]').exists()).toBe(true);
    expect(card!.get('a[href="https://console.cloud.tencent.com/cam/capi"]').exists()).toBe(true);
    expect(
      card!.get('a[href="https://cloud.tencent.com/document/product/1110/36841"]').exists(),
    ).toBe(true);
    const inputs = card!.findAll("input").filter((input) => input.attributes("type") !== "checkbox");
    await inputs[0]!.setValue("123456789");
    await inputs[1]!.setValue("app-secret-value");
    await inputs[2]!.setValue("cloud-secret-id-value");
    await inputs[3]!.setValue("cloud-secret-key-value");

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        turnstile_enabled: false,
        tencent_captcha_enabled: true,
        aliyun_captcha_enabled: false,
        tencent_captcha_app_id: "123456789",
        tencent_captcha_app_secret_key: "app-secret-value",
        tencent_captcha_cloud_secret_id: "cloud-secret-id-value",
        tencent_captcha_cloud_secret_key: "cloud-secret-key-value",
        tencent_captcha_region: "cn",
      }),
    );
  });

  it("腾讯天御切换到国际站后保存站点并更新控制台入口", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openSecurityTab(wrapper);

    await wrapper.get('[data-testid="captcha-enabled-toggle"]').setValue(true);
    await wrapper.get('[data-testid="captcha-provider-tencent"]').trigger("click");
    await wrapper.get('[data-testid="tencent-captcha-region-intl"]').trigger("click");

    const card = wrapper
      .findAll(".card")
      .find((node) => node.text().includes("admin.settings.captcha.title"));
    expect(card).toBeDefined();
    expect(card!.get('a[href="https://console.tencentcloud.com/captcha/graphical"]').exists()).toBe(
      true,
    );
    expect(card!.get('a[href="https://console.tencentcloud.com/cam/capi"]').exists()).toBe(true);

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        tencent_captcha_enabled: true,
        tencent_captcha_region: "intl",
      }),
    );
  });

  it("人机验证切换到阿里云并保存配置", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openSecurityTab(wrapper);

    const masterToggle = wrapper.get('[data-testid="captcha-enabled-toggle"]');
    await masterToggle.setValue(true);

    await wrapper.get('[data-testid="captcha-provider-aliyun"]').trigger("click");
    await flushPromises();

    const card = wrapper
      .findAll(".card")
      .find((node) => node.text().includes("admin.settings.captcha.title"));
    expect(card).toBeDefined();
    expect(card!.text()).toContain("admin.settings.aliyunCaptcha.region");
    expect(card!.text()).not.toContain("admin.settings.turnstile.siteKey");
    const inputs = card!.findAll("input").filter((input) => input.attributes("type") !== "checkbox");
    await inputs[0]!.setValue("prefix-1");
    await inputs[1]!.setValue("scene-1");
    await inputs[2]!.setValue("ak-id");
    await inputs[3]!.setValue("ak-secret-value");

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        turnstile_enabled: false,
        tencent_captcha_enabled: false,
        aliyun_captcha_enabled: true,
        aliyun_captcha_prefix: "prefix-1",
        aliyun_captcha_scene_id: "scene-1",
        aliyun_captcha_access_key_id: "ak-id",
        aliyun_captcha_access_key_secret: "ak-secret-value",
        aliyun_captcha_region: "cn",
      }),
    );
  });

  it("关闭人机验证总开关会同时关闭所有服务商", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      tencent_captcha_enabled: true,
      tencent_captcha_app_id: "123456789",
      tencent_captcha_app_secret_key_configured: true,
      tencent_captcha_cloud_secret_id_configured: true,
      tencent_captcha_cloud_secret_key_configured: true,
    });
    const wrapper = mountView();
    await flushPromises();
    await openSecurityTab(wrapper);

    const masterToggle = wrapper.get('[data-testid="captcha-enabled-toggle"]');
    expect((masterToggle.element as HTMLInputElement).checked).toBe(true);
    // 加载后选中项跟随已启用的服务商
    expect(wrapper.text()).toContain("admin.settings.tencentCaptcha.appId");

    await masterToggle.setValue(false);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        turnstile_enabled: false,
        tencent_captcha_enabled: false,
        aliyun_captcha_enabled: false,
      }),
    );
  });

  it("disables passkey sign-in when the RP configuration is unavailable", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      passkey_enabled: false,
      passkey_configured: false,
      passkey_rp_id: "",
      passkey_rp_origins: [],
    });
    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    const settings = wrapper.get('[data-testid="passkey-settings"]');
    expect(settings.get('[data-testid="passkey-toggle"]').attributes("disabled")).toBeDefined();
    const status = settings.get('[data-testid="passkey-config-status"]');
    expect(status.text()).toContain(
      "admin.settings.security.passkeyNotConfigured",
    );
    expect(status.text()).toContain("webauthn.enabled");
    expect(status.text()).toContain("webauthn.rp_id");
    expect(status.text()).toContain("webauthn.rp_origins");
    expect(status.text()).toContain("然后重启服务");
  });

  it("loads, edits, validates, and saves forwarded client-IP headers", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      api_key_acl_trust_forwarded_ip: false,
      forwarded_client_ip_headers: ["cf-connecting-ip", "X-Real-IP"],
    });
    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    const card = wrapper
      .findAll(".card")
      .find((node) => node.text().includes("admin.settings.apiKeyAcl.title"));
    expect(card).toBeDefined();
    const toggle = card!.get('input[type="checkbox"]');
    expect((toggle.element as HTMLInputElement).checked).toBe(false);
    expect(card!.find('[data-testid="forwarded-client-ip-headers-input"]').exists()).toBe(false);

    await toggle.setValue(true);
    expect(card!.findAll('[data-testid="forwarded-client-ip-header-tag"]')).toHaveLength(2);
    expect(card!.text()).toContain("Cf-Connecting-Ip");
    expect(card!.text()).toContain("X-Real-Ip");
    showError.mockClear();

    const input = card!.get('[data-testid="forwarded-client-ip-headers-input"]');
    await input.setValue("x-client-ip");
    await input.trigger("keydown", { key: "Enter" });
    await input.setValue("X-CLIENT-IP");
    await input.trigger("keydown", { key: "Enter" });
    await input.setValue("invalid header");
    await input.trigger("keydown", { key: "Enter" });
    expect(showError).toHaveBeenCalledTimes(1);
    expect(card!.findAll('[data-testid="forwarded-client-ip-header-tag"]')).toHaveLength(3);

    const realIpTag = card!
      .findAll('[data-testid="forwarded-client-ip-header-tag"]')
      .find((tag) => tag.text().includes("X-Real-Ip"));
    expect(realIpTag).toBeDefined();
    await realIpTag!.get("button").trigger("click");
    expect(card!.text()).not.toContain("X-Real-Ip");

    await toggle.setValue(false);
    expect(card!.find('[data-testid="forwarded-client-ip-headers-input"]').exists()).toBe(false);
    await toggle.setValue(true);
    expect(card!.text()).toContain("X-Client-Ip");

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        api_key_acl_trust_forwarded_ip: true,
        forwarded_client_ip_headers: ["Cf-Connecting-Ip", "X-Client-Ip"],
      }),
    );
  });

  it("loads, validates, and saves frontend_url_allowlist under password reset settings", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      email_verify_enabled: true,
      password_reset_enabled: true,
      frontend_url: "https://main.example.com",
      frontend_url_allowlist: [
        "https://mirror.example.com",
        "https://alt.example.com/portal",
      ],
    });
    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    const textarea = wrapper.get('[data-testid="frontend-url-allowlist-input"]');
    expect((textarea.element as HTMLTextAreaElement).value).toBe(
      "https://mirror.example.com\nhttps://alt.example.com/portal",
    );

    // Invalid entry blocks submit and surfaces an error
    showError.mockClear();
    updateSettings.mockClear();
    await textarea.setValue("https://mirror.example.com\nhttps://user:pass@evil.example.com");
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();
    expect(showError).toHaveBeenCalledTimes(1);
    expect(updateSettings).not.toHaveBeenCalled();

    // Valid entries trim trailing slashes, skip blank lines, and deduplicate
    showError.mockClear();
    await textarea.setValue(
      "  https://mirror.example.com/ \n\nhttps://mirror.example.com\nhttps://new.example.com:8443/sub/\n",
    );
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(showError).not.toHaveBeenCalled();
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        frontend_url: "https://main.example.com",
        frontend_url_allowlist: [
          "https://mirror.example.com",
          "https://new.example.com:8443/sub",
        ],
      }),
    );
  });

  it("loads, edits, and saves recharge bonus tiers and the notice", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      payment_recharge_bonus_tiers: [
        { min_amount: 500, bonus_percent: 30 },
        { min_amount: 100, bonus_percent: 20 },
      ],
      payment_recharge_bonus_notice: "满 100 送 20%",
    });
    const wrapper = mountView();

    await flushPromises();
    await openPaymentTab(wrapper);

    // 回填按阈值升序，并渲染区间预览（首段为「不赠送」）
    let rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    expect(rows).toHaveLength(2);
    const minValue = (row: (typeof rows)[number]) =>
      (row.get('[data-testid="recharge-bonus-tier-min-input"]').element as HTMLInputElement).value;
    expect(minValue(rows[0]!)).toBe("100");
    expect(minValue(rows[1]!)).toBe("500");
    expect(wrapper.get('[data-testid="recharge-bonus-tier-preview"]').text()).toContain(
      "admin.settings.payment.rechargeBonus.previewRangeNone",
    );

    await wrapper.get('[data-testid="recharge-bonus-tier-add"]').trigger("click");
    rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    expect(rows).toHaveLength(3);
    expect(rows[2]!.find('[data-testid="recharge-bonus-tier-incomplete"]').exists()).toBe(true);

    // 与已有档位重复的阈值行内报错，改成新阈值后消失
    await rows[2]!.get('[data-testid="recharge-bonus-tier-min-input"]').setValue("100");
    await rows[2]!.get('[data-testid="recharge-bonus-tier-percent-input"]').setValue("25");
    rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    expect(rows[2]!.find('[data-testid="recharge-bonus-tier-error"]').exists()).toBe(true);
    await rows[2]!.get('[data-testid="recharge-bonus-tier-min-input"]').setValue("1000");
    rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    expect(rows[2]!.find('[data-testid="recharge-bonus-tier-error"]').exists()).toBe(false);

    // 切到折扣模式：百分比 ≥ 100 行内报错，改回 < 100 后消失
    await wrapper.get('[data-testid="recharge-bonus-mode-discount"]').trigger("click");
    rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    await rows[2]!.get('[data-testid="recharge-bonus-tier-percent-input"]').setValue("100");
    rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    expect(rows[2]!.get('[data-testid="recharge-bonus-tier-error"]').text()).toContain("invalidDiscountPercent");
    await rows[2]!.get('[data-testid="recharge-bonus-tier-percent-input"]').setValue("25");
    rows = wrapper.findAll('[data-testid="recharge-bonus-tier-row"]');
    expect(rows[2]!.find('[data-testid="recharge-bonus-tier-error"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="recharge-bonus-tier-preview"]').text()).toContain(
      "admin.settings.payment.rechargeBonus.previewRangeDiscount",
    );

    const notice = wrapper.get('[data-testid="recharge-bonus-notice-input"]');
    expect((notice.element as HTMLTextAreaElement).value).toBe("满 100 送 20%");
    await notice.setValue("**新活动**");

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_recharge_bonus_tiers: [
          { min_amount: 100, bonus_percent: 20 },
          { min_amount: 500, bonus_percent: 30 },
          { min_amount: 1000, bonus_percent: 25 },
        ],
        payment_recharge_bonus_mode: "discount",
        payment_recharge_bonus_notice: "**新活动**",
      }),
    );
  });

  it("drops incomplete recharge bonus rows and submits an empty list when cleared", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      payment_recharge_bonus_tiers: [{ min_amount: 100, bonus_percent: 20 }],
    });
    const wrapper = mountView();

    await flushPromises();
    await openPaymentTab(wrapper);

    await wrapper.get('[data-testid="recharge-bonus-tier-remove"]').trigger("click");
    await wrapper.get('[data-testid="recharge-bonus-tier-add"]').trigger("click");
    expect(wrapper.findAll('[data-testid="recharge-bonus-tier-row"]')).toHaveLength(1);

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ payment_recharge_bonus_tiers: [] }),
    );
  });

  it("links payment guidance to README sections instead of removed payment docs", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openPaymentTab(wrapper);

    const paymentLinks = wrapper
      .findAll("a")
      .filter((node) =>
        ["查看支付配置说明", "查看支持的支付方式"].includes(node.text()),
      );

    expect(paymentLinks).toHaveLength(2);
    expect(paymentLinks[0]?.attributes("href")).toBe(
      "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT_CN.md",
    );
    expect(paymentLinks[1]?.attributes("href")).toBe(
      "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT_CN.md#支持的支付方式",
    );
    for (const link of paymentLinks) {
      expect(link.attributes("href")).toContain("docs/PAYMENT");
    }

    localeRef.value = "en-US";
    await nextTick();
    expect(paymentLinks[0]?.attributes("href")).toBe(
      "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT.md",
    );
    expect(paymentLinks[1]?.attributes("href")).toBe(
      "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT.md#supported-payment-methods",
    );
    await openSecurityTab(wrapper);
    expect(wrapper.text()).toContain("Email OAuth Sign-in");
    (wrapper.vm as any).form.github_oauth_enabled = true;
    await nextTick();
    expect(wrapper.text()).toContain("Backend Callback URL");
  });

  it("does not submit legacy visible payment method settings", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openPaymentTab(wrapper);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    const payload = updateSettings.mock.calls[0]?.[0];
    expect(payload).not.toHaveProperty("payment_visible_method_alipay_source");
    expect(payload).not.toHaveProperty("payment_visible_method_wxpay_source");
    expect(payload).not.toHaveProperty("payment_visible_method_alipay_enabled");
    expect(payload).not.toHaveProperty("payment_visible_method_wxpay_enabled");
  });

  it("submits the admin recharge affiliate rebate setting", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      affiliate_enabled: true,
      affiliate_admin_recharge_enabled: true,
    });

    const wrapper = mountView();

    await flushPromises();
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        affiliate_admin_recharge_enabled: true,
      }),
    );
  });

  it("requires a positive exchange rate when saving enabled order rebates", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      affiliate_enabled: true,
      affiliate_order_required: true,
      affiliate_cny_per_usd: "",
    });
    const wrapper = mountView();
    await flushPromises();
    await wrapper.find("form").trigger("submit.prevent");
    expect(updateSettings).not.toHaveBeenCalled();

    await wrapper.get("#settings-tab-features").trigger("click");
    const rate = wrapper.get("#affiliate-cny-per-usd");
    await rate.setValue("0");
    await wrapper.find("form").trigger("submit.prevent");
    expect(updateSettings).not.toHaveBeenCalled();

    await rate.setValue("7.15");
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();
    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
      affiliate_order_required: true,
      affiliate_cny_per_usd: "7.15",
    }));
  });

  it("replaces ingress timeout rules from the Gateway tab", async () => {
    const original = [{ domain: "a.demo.com", timeout_seconds: 120 }];
    getSettings.mockResolvedValueOnce({ ...baseSettingsResponse, gateway_ingress_timeouts: original });
    const wrapper = mountView();
    await flushPromises();
    await wrapper.get("#settings-tab-gateway").trigger("click");
    const section = wrapper.get('section[aria-labelledby="gateway-ingress-timeouts-heading"]');
    expect((section.get("input[type=text]").element as HTMLInputElement).value).toBe("a.demo.com");
    await section.get("input[type=number]").setValue("0");
    await wrapper.get("form").trigger("submit.prevent");
    expect(updateSettings).not.toHaveBeenCalled();
    await section.get("input[type=number]").setValue("90");
    await section.get("button[aria-label]").trigger("click");
    await section.get("button").trigger("click");
    await section.get("input[type=text]").setValue("b.demo.com");
    await wrapper.get("form").trigger("submit.prevent");
    await flushPromises();
    expect(updateSettings).toHaveBeenCalledOnce();
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ gateway_ingress_timeouts: [{ domain: "b.demo.com", timeout_seconds: 120 }] }),
    );
    wrapper.unmount();
  });

  it("submits Anthropic cache TTL injection gateway setting", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      enable_anthropic_cache_ttl_1h_injection: true,
    });

    const wrapper = mountView();

    await flushPromises();
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        enable_anthropic_cache_ttl_1h_injection: true,
      }),
    );
  });

  it("submits message cache_control rewrite gateway setting", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      rewrite_message_cache_control: true,
    });

    const wrapper = mountView();

    await flushPromises();
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        rewrite_message_cache_control: true,
      }),
    );
  });

  it("submits Claude OAuth system prompt injection gateway settings", async () => {
    const blocks = `[{"type":"text","text":"custom block","cache_control":true}]`;
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      enable_claude_oauth_system_prompt_injection: false,
      claude_oauth_system_prompt_blocks: blocks,
    });

    const wrapper = mountView();

    await flushPromises();
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        enable_claude_oauth_system_prompt_injection: false,
      }),
    );
    const payload = updateSettings.mock.calls[0][0] as {
      claude_oauth_system_prompt_blocks: string;
    };
    expect(JSON.parse(payload.claude_oauth_system_prompt_blocks)).toEqual([
      {
        enabled: true,
        type: "text",
        text: "custom block",
        cache_control: {
          type: "ephemeral",
          ttl: "5m",
        },
      },
    ]);
  });

  it("submits Antigravity user agent version gateway setting", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      antigravity_user_agent_version: "1.23.2",
    });

    const wrapper = mountView();

    await flushPromises();
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        antigravity_user_agent_version: "1.23.2",
      }),
    );
  });

  it("loads and submits the legacy Codex client profile compatibility switch", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      codex_legacy_client_profile_compatibility_enabled: true,
    });

    const wrapper = mountView();
    await flushPromises();
    await openGatewayTab(wrapper);

    const toggle = wrapper.get('[data-testid="codex-legacy-client-profile-compatibility-toggle"]');
    expect((toggle.element as HTMLInputElement).checked).toBe(true);

    await toggle.setValue(false);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        codex_legacy_client_profile_compatibility_enabled: false,
      }),
    );
  });

  it("updates provider enablement immediately and reloads providers", async () => {
    const provider = {
      id: 7,
      provider_key: "alipay",
      name: "Official Alipay",
      config: {},
      supported_types: ["alipay"],
      enabled: false,
      payment_mode: "",
      refund_enabled: false,
      allow_user_refund: false,
      limits: "",
      sort_order: 0,
    };
    getProviders.mockReset();
    getProviders
      .mockResolvedValueOnce({ data: [provider] })
      .mockResolvedValueOnce({ data: [{ ...provider, enabled: true }] });
    updateProvider.mockResolvedValue({ data: { ...provider, enabled: true } });

    const PaymentProviderListStub = defineComponent({
      emits: ["toggleField"],
      setup(_, { emit }) {
        return () =>
          h(
            "button",
            {
              class: "provider-toggle-stub",
              onClick: () => emit("toggleField", provider, "enabled"),
            },
            "toggle provider",
          );
      },
    });

    const wrapper = mount(SettingsView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          RouterLink: RouterLinkStub,
          Select: SelectStub,
          Toggle: ToggleStub,
          Icon: true,
          ConfirmDialog: true,
          PaymentProviderList: PaymentProviderListStub,
          PaymentProviderDialog: true,
          GroupBadge: true,
          GroupOptionItem: true,
          ProxySelector: true,
          ImageUpload: ImageUploadStub,
          BackupSettings: true,
          ImageTaskSettings: true,
        },
      },
    });

    await flushPromises();
    await openPaymentTab(wrapper);
    await wrapper.get(".provider-toggle-stub").trigger("click");
    await flushPromises();

    expect(updateProvider).toHaveBeenCalledWith(7, { enabled: true });
    expect(getProviders).toHaveBeenCalledTimes(2);
  });

  it("renders advanced scheduler copy as local experimental gateway policy", async () => {
    const wrapper = mountView();

    await flushPromises();

    expect(wrapper.text()).toContain("OpenAI 实验调度策略");
    expect(wrapper.text()).toContain(
      "默认关闭。开启后仅影响本网关在 OpenAI 账号间的实验性调度选择逻辑",
    );
    expect(wrapper.text()).not.toContain("OpenAI 高级调度器");
  });

  it("summarizes target and other-model actions, then switches to all models", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      openai_fast_policy_settings: {
        rules: [
          {
            service_tier: "all",
            action: "filter",
            scope: "all",
            model_whitelist: ["gpt-5.6-sol"],
            fallback_action: "pass",
          },
        ],
      },
    });
    const wrapper = mountView();

    await flushPromises();
    await openGatewayTab(wrapper);

    const summary = wrapper.get('[data-testid="openai-fast-policy-summary-0"]');
    expect(summary.text()).toContain("目标模型");
    expect(summary.text()).toContain("过滤");
    expect(summary.text()).toContain("其他模型");
    expect(summary.text()).toContain("透传");

    await wrapper
      .get(
        '[role="group"][aria-labelledby="openai-fast-policy-models-label-0"] input[type="text"]',
      )
      .setValue("");
    expect(summary.text()).toContain("全部模型");
    expect(summary.text()).toContain("过滤");
    expect(summary.text()).not.toContain("其他模型");
    expect(summary.text()).not.toContain("透传");
  });

  it("loads and saves configurable Grok cross-client model mapping", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      grok_default_text_model: "grok-4.1-fast",
      grok_cross_client_model_map_enabled: true,
    });
    const wrapper = mountView();

    await flushPromises();
    await openGatewayTab(wrapper);

    const modelInput = wrapper.get('[data-testid="grok-default-text-model"]');
    const mappingToggle = wrapper.get(
      '[data-testid="grok-cross-client-model-map-toggle"]',
    );
    expect((modelInput.element as HTMLInputElement).value).toBe("grok-4.1-fast");
    expect((mappingToggle.element as HTMLInputElement).checked).toBe(true);

    await modelInput.setValue("grok-custom-text");
    await mappingToggle.setValue(false);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    const payload = updateSettings.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(payload.grok_default_text_model).toBe("grok-custom-text");
    expect(payload.grok_cross_client_model_map_enabled).toBe(false);
  });

  it("does not offer the obsolete first-event timing mode", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openGatewayTab(wrapper);
    expect(wrapper.find('[data-testid="openai-ttft-mode"]').exists()).toBe(false);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();
    expect(updateSettings.mock.calls.at(-1)?.[0]).not.toHaveProperty("openai_ttft_mode");
  });

  it("loads fail-safe-off Ollama Cloud usage refresh settings and saves an explicit opt-in", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openGatewayTab(wrapper);

    const card = wrapper.get('[data-testid="ollama-cloud-usage-global-settings"]');
    expect(card.isVisible()).toBe(true);
    expect(
      (card.get('[data-testid="ollama-cloud-usage-global-enabled"]').element as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(card.find('[data-testid="ollama-cloud-usage-global-interval"]').exists()).toBe(false);

    await card.get('[data-testid="ollama-cloud-usage-global-enabled"]').setValue(true);
    await card.get('[data-testid="ollama-cloud-usage-global-debounce"]').setValue(3);
    await card.get('[data-testid="ollama-cloud-usage-global-interval"]').setValue(90);
    await card.get('[data-testid="ollama-cloud-usage-global-save"]').trigger("click");
    await flushPromises();

    expect(updateOllamaCloudUsageSettings).toHaveBeenCalledWith({
      enabled: true,
      interval_minutes: 90,
      debounce_minutes: 3,
    });
  });

  it("places and explains rate controls for both scheduling modes", async () => {
    const wrapper = mountView();

    await flushPromises();
    expect(
      wrapper.find('[data-testid="openai-oauth-scheduling-rate-multiplier"]').exists(),
    ).toBe(false);

    const lowRateToggle = wrapper.get('[data-testid="openai-low-rate-priority-toggle"]');
    await lowRateToggle.setValue(true);
    const priorityModeText = wrapper.text();
    expect(priorityModeText).toContain(
      "同一分组同时包含 API Key 和 OAuth 账号时，OAuth 账号按此倍率与已探测的 API Key 计费倍率一起排序。",
    );
    expect(priorityModeText.indexOf("低倍率优先")).toBeLessThan(
      priorityModeText.indexOf("OAuth 调度参考倍率"),
    );
    expect(priorityModeText.indexOf("OAuth 调度参考倍率")).toBeLessThan(
      priorityModeText.indexOf("OpenAI 实验调度策略"),
    );

    const oauthRateInput = wrapper.get(
      '[data-testid="openai-oauth-scheduling-rate-multiplier"]',
    );
    await oauthRateInput.setValue("0.05");
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        openai_low_upstream_rate_priority_enabled: true,
        openai_oauth_scheduling_rate_multiplier: 0.05,
      }),
    );

    await wrapper
      .get('[data-testid="openai-advanced-scheduler-toggle"]')
      .setValue(true);
    expect(
      wrapper.find('[data-testid="openai-low-rate-priority-toggle"]').exists(),
    ).toBe(false);
    expect(
      wrapper.find('[data-testid="openai-oauth-scheduling-rate-multiplier"]').exists(),
    ).toBe(true);
    const weightedModeText = wrapper.text();
    expect(weightedModeText).toContain(
      "同一分组同时包含 API Key 和 OAuth 账号时，计算“计费倍率”得分时，OAuth 账号按此倍率参与计算。",
    );
    expect(weightedModeText).not.toContain(
      "OAuth 账号按此倍率与已探测的 API Key 计费倍率一起排序。",
    );
    expect(weightedModeText.indexOf("订阅优先")).toBeLessThan(
      weightedModeText.indexOf("OAuth 调度参考倍率"),
    );
    expect(weightedModeText.indexOf("OAuth 调度参考倍率")).toBeLessThan(
      weightedModeText.indexOf("调度权值覆盖"),
    );
    expect(weightedModeText).toContain("计费倍率");
  });

  it("passes translated upload and remove labels to the payment help image uploader", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openPaymentTab(wrapper);

    const imageUploads = wrapper.findAll(".image-upload-stub");
    expect(imageUploads.length).toBeGreaterThan(0);

    const paymentHelpImageUpload = imageUploads.find(
      (node) => node.attributes("data-placeholder") === "admin.settings.payment.helpImagePlaceholder",
    );

    expect(paymentHelpImageUpload).toBeDefined();
    expect(paymentHelpImageUpload?.attributes("data-upload-label")).toBe("上传图片");
    expect(paymentHelpImageUpload?.attributes("data-remove-label")).toBe("移除");
  });

  it("normalizes null supported_types from API so provider card stays visible", async () => {
    // Backend returns null for supported_types when the list is empty
    // (Go nil slice → JSON null). Without normalization, ProviderCard's
    // isSelected() throws TypeError on null.includes(), causing the card
    // to vanish from the list.
    const providerWithNullTypes = {
      id: 42,
      provider_key: "easypay",
      name: "EasyPay",
      config: {},
      supported_types: null as unknown as string[],
      enabled: true,
      payment_mode: "",
      refund_enabled: false,
      allow_user_refund: false,
      limits: "",
      sort_order: 0,
    };
    getProviders.mockReset();
    getProviders.mockResolvedValue({ data: [providerWithNullTypes] });

    let receivedProviders: Array<Record<string, unknown>> = [];
    const PaymentProviderListCapture = defineComponent({
      props: {
        providers: {
          type: Array,
          default: () => [],
        },
      },
      setup(props) {
        receivedProviders = props.providers as Array<Record<string, unknown>>;
        return () => h("div", { class: "provider-list-capture" });
      },
    });

    const wrapper = mount(SettingsView, {
      global: {
        stubs: {
          AppLayout: AppLayoutStub,
          RouterLink: RouterLinkStub,
          Select: SelectStub,
          Toggle: ToggleStub,
          Icon: true,
          ConfirmDialog: true,
          PaymentProviderList: PaymentProviderListCapture,
          PaymentProviderDialog: true,
          GroupBadge: true,
          GroupOptionItem: true,
          ProxySelector: true,
          ImageUpload: ImageUploadStub,
          BackupSettings: true,
          ImageTaskSettings: true,
        },
      },
    });

    await flushPromises();
    await openPaymentTab(wrapper);

    // The provider should still be in the list
    expect(receivedProviders.length).toBe(1);
    // supported_types should be normalized to an empty array, not null
    expect(Array.isArray(receivedProviders[0].supported_types)).toBe(true);
    expect(receivedProviders[0].supported_types).toEqual([]);
  });

  it("manages payment provider dialogs, conflicts, toggles, and type disabling", async () => {
    expectConsoleDiagnostic("warn", "[payment]", { match: "prefix" });
    getProviders.mockResolvedValue({ data: [] });
    createProvider.mockResolvedValue({});
    updateProvider.mockResolvedValue({});
    updateSettings.mockImplementation(async (payload) => ({ ...baseSettingsResponse, ...payload }));
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      const alipay = { id: 1, provider_key: "alipay", name: "Alipay", enabled: true, refund_enabled: true, allow_user_refund: true, supported_types: ["alipay"] };
      const wxpay = { id: 2, provider_key: "wxpay", name: "WxPay", enabled: true, refund_enabled: false, allow_user_refund: false, supported_types: ["wxpay"] };

      vm.providers = [alipay, wxpay];
      vm.form.payment_enabled_types = ["alipay", "wxpay"];
      vm.togglePaymentType("alipay");
      await flushPromises();
      expect(vm.form.payment_enabled_types).toEqual(["wxpay"]);
      expect(updateProvider).toHaveBeenCalledWith(1, { enabled: false });
      expect(alipay.enabled).toBe(false);
      vm.togglePaymentType("stripe");
      expect(vm.form.payment_enabled_types).toEqual(["wxpay", "stripe"]);

      vm.form.payment_enabled_types = ["wxpay"];
      updateProvider.mockRejectedValueOnce(new Error("offline"));
      vm.togglePaymentType("wxpay");
      await flushPromises();
      expect(vm.form.payment_enabled_types).toEqual([]);
      expect(wxpay.enabled).toBe(true);

      expect(vm.getProviderVisibleMethods({ ...alipay, enabled: false })).toEqual([]);
      expect(vm.getProviderVisibleMethods({ ...alipay, enabled: true, supported_types: [] })).toEqual(["alipay"]);
      expect(vm.getProviderVisibleMethods({ ...alipay, enabled: true, supported_types: ["wxpay", "alipay"] })).toEqual(["alipay"]);
      expect(vm.getProviderVisibleMethods({ ...wxpay, enabled: true, supported_types: [] })).toEqual(["wxpay"]);
      expect(vm.getProviderVisibleMethods({ ...wxpay, enabled: true, supported_types: ["wxpay"] })).toEqual(["wxpay"]);
      expect(vm.getProviderVisibleMethods({ ...alipay, provider_key: "easypay", enabled: true, supported_types: ["alipay", "wxpay", "other"] })).toEqual(["alipay", "wxpay"]);

      vm.providers = [{ ...alipay, enabled: true }, { ...wxpay, enabled: true }];
      expect(vm.findProviderEnablementConflict({ ...alipay, id: 3, enabled: true, supported_types: ["alipay"] })).toMatchObject({ method: "alipay" });

      const resetDialog = vi.fn();
      const loadProvider = vi.fn();
      vm.providerDialogRef = { reset: resetDialog, loadProvider };
      vm.form.payment_enabled_types = [];
      vm.openCreateProvider();
      expect(resetDialog).toHaveBeenLastCalledWith("easypay");
      expect(vm.editingProvider).toBeNull();
      expect(vm.showProviderDialog).toBe(true);
      vm.form.payment_enabled_types = ["stripe"];
      vm.openCreateProvider();
      expect(resetDialog).toHaveBeenLastCalledWith("stripe");
      vm.openEditProvider(alipay);
      expect(loadProvider).toHaveBeenCalledWith(alipay);
      expect(vm.editingProvider).toEqual(alipay);

      vm.providers = [{ ...alipay, enabled: true }];
      vm.editingProvider = null;
      vm.showProviderDialog = true;
      createProvider.mockReset().mockResolvedValue({});
      await vm.handleSaveProvider({ provider_key: "alipay", enabled: true, supported_types: ["alipay"], name: "Conflict" });
      expect(showError).toHaveBeenCalledWith("admin.settings.payment.enableConflict");
      expect(createProvider).not.toHaveBeenCalled();

      vm.providers = [];
      getProviders.mockResolvedValue({ data: [] });
      await vm.handleSaveProvider({ provider_key: "easypay", enabled: true, supported_types: ["alipay"], name: "Easy" });
      expect(createProvider).toHaveBeenCalledWith({ provider_key: "easypay", enabled: true, supported_types: ["alipay"], name: "Easy" });
      expect(vm.showProviderDialog).toBe(false);
      expect(vm.providerSaving).toBe(false);

      vm.editingProvider = alipay;
      updateProvider.mockReset().mockResolvedValue({});
      await vm.handleSaveProvider({});
      expect(updateProvider).toHaveBeenCalledWith(1, {});

      vm.editingProvider = null;
      vm.providers = [];
      createProvider.mockRejectedValueOnce(new Error("rejected"));
      await vm.handleSaveProvider({ provider_key: "easypay", enabled: false, supported_types: [], name: "Broken" });
      expect(showError).toHaveBeenLastCalledWith("error");
      expect(vm.providerSaving).toBe(false);

      const toggleProvider = { id: 5, provider_key: "alipay", name: "Toggle", enabled: false, refund_enabled: true, allow_user_refund: true, supported_types: ["alipay"] };
      vm.providers = [toggleProvider];
      getProviders.mockResolvedValue({ data: [toggleProvider] });
      updateProvider.mockReset().mockResolvedValue({});
      await vm.handleToggleField(toggleProvider, "allow_user_refund");
      expect(updateProvider).toHaveBeenLastCalledWith(5, { allow_user_refund: false });
      await vm.handleToggleField(toggleProvider, "enabled");
      expect(updateProvider).toHaveBeenLastCalledWith(5, { enabled: true });
      updateProvider.mockRejectedValueOnce(new Error("rejected"));
      await vm.handleToggleField(toggleProvider, "refund_enabled");
      expect(showError).toHaveBeenLastCalledWith("error");

      const typeProvider = { ...toggleProvider, id: 6, enabled: false, supported_types: undefined };
      updateProvider.mockReset().mockResolvedValue({});
      await vm.handleToggleType(typeProvider, "alipay");
      expect(updateProvider).toHaveBeenLastCalledWith(6, { supported_types: ["alipay"] });
      typeProvider.supported_types = ["alipay"];
      await vm.handleToggleType(typeProvider, "alipay");
      expect(updateProvider).toHaveBeenLastCalledWith(6, { supported_types: [] });
      vm.providers = [{ ...alipay, enabled: true }];
      typeProvider.enabled = true;
      typeProvider.provider_key = "alipay";
      updateProvider.mockClear();
      await vm.handleToggleType(typeProvider, "wxpay");
      expect(showError).toHaveBeenLastCalledWith("admin.settings.payment.enableConflict");
      expect(updateProvider).not.toHaveBeenCalled();
      typeProvider.provider_key = "easypay";
      updateProvider.mockRejectedValueOnce(new Error("rejected"));
      await vm.handleToggleType(typeProvider, "alipay");
      expect(showError).toHaveBeenLastCalledWith("error");
    } finally {
      wrapper.unmount();
    }
  });

  it("covers settings helpers, computed setters, and fast-policy rule editing", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      vm.wsTestResult = { ok: true };
      vm.openTestDialog();
      expect(vm.wsTestDialogOpen).toBe(true);
      expect(vm.wsTestResult).toBeNull();

      vm.form.account_quota_notify_emails = null;
      vm.addQuotaNotifyEmail();
      vm.addQuotaNotifyEmail();
      expect(vm.form.account_quota_notify_emails).toHaveLength(2);
      expect(vm.form.account_quota_notify_emails[0]).toMatchObject({ email: "", disabled: false, verified: true });

      const endpointsBefore = vm.form.custom_endpoints.length;
      vm.addEndpoint();
      expect(vm.form.custom_endpoints).toHaveLength(endpointsBefore + 1);
      vm.removeEndpoint(vm.form.custom_endpoints.length - 1);
      expect(vm.form.custom_endpoints).toHaveLength(endpointsBefore);

      const docsBefore = vm.form.login_agreement_documents.length;
      vm.addLoginAgreementDocument();
      expect(vm.form.login_agreement_documents).toHaveLength(docsBefore + 1);
      vm.removeLoginAgreementDocument(vm.form.login_agreement_documents.length - 1);
      expect(vm.form.login_agreement_documents).toHaveLength(docsBefore);

      vm.openaiFastPolicyForm.rules = [];
      vm.addOpenAIFastPolicyRule();
      const rule = vm.openaiFastPolicyForm.rules[0];
      expect(rule).toMatchObject({ service_tier: "priority", action: "filter", scope: "all" });
      vm.addOpenAIFastPolicyModelPattern(rule);
      rule.model_whitelist[0] = "gpt-*";
      vm.addOpenAIFastPolicyModelPattern(rule);
      vm.removeOpenAIFastPolicyModelPattern(rule, 1);
      expect(rule.model_whitelist).toEqual(["gpt-*"]);
      vm.removeOpenAIFastPolicyRule(0);
      expect(vm.openaiFastPolicyForm.rules).toEqual([]);
      const bareRule = { ...rule, model_whitelist: undefined };
      vm.addOpenAIFastPolicyModelPattern(bareRule);
      expect(bareRule.model_whitelist).toEqual([""]);

      vm.riskControlAllowlistedUserIds = [2, 3];
      expect(vm.form.cyber_policy_user_allowlist).toBe("2,3");
      vm.captchaProviderSelection = "tencent";
      vm.captchaMasterEnabled = true;
      expect(vm.form.tencent_captcha_enabled).toBe(true);
      vm.captchaMasterEnabled = false;
      expect(vm.form.tencent_captcha_enabled).toBe(false);
      expect(vm.form.turnstile_enabled).toBe(false);
      expect(vm.form.aliyun_captcha_enabled).toBe(false);

      vm.form.api_base_url = "https://example.test";
      await vm.setAndCopyEmailOAuthRedirectUrl("github");
      await vm.setAndCopyEmailOAuthRedirectUrl("google");
      expect(vm.form.github_oauth_redirect_url).toBe("https://example.test/api/v1/auth/oauth/github/callback");
      expect(vm.form.google_oauth_redirect_url).toBe("https://example.test/api/v1/auth/oauth/google/callback");
      vm.form.api_base_url = "https://example.test/api/v1";
      expect(vm.buildApiCallbackUrl("/custom")).toBe("https://example.test/api/v1/custom");
      vm.form.api_base_url = "https://example.test/";
      expect(vm.buildApiCallbackUrl("custom")).toBe("https://example.test/api/v1/custom");
    } finally {
      wrapper.unmount();
    }
  });

  it("debounces affiliate table search and clears selected or reset affiliate users", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    listAffiliateUsers.mockResolvedValue({ items: [], total: 0 });
    clearAffiliateUser.mockResolvedValue({});
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      vm.affiliateModal.selectedUser = { id: 7, email: "user@example.test" };
      vm.clearSelectedAffiliateUser();
      expect(vm.affiliateModal.selectedUser).toBeNull();

      vm.affiliateState.search = "alice";
      vm.onAffiliateSearchInput();
      await vi.advanceTimersByTimeAsync(300);
      await flushPromises();
      expect(listAffiliateUsers).toHaveBeenCalledWith(expect.objectContaining({ page: 1, search: "alice" }));

      vm.askResetAffiliateUser({ user_id: 9, email: "reset@example.test" });
      expect(vm.affiliateConfirmDialog.show).toBe(true);
      expect(vm.affiliateConfirmDialog.message).toContain("reset@example.test");
      await vm.handleAffiliateConfirm();
      expect(clearAffiliateUser).toHaveBeenCalledWith(9);
      expect(showSuccess).toHaveBeenCalledWith("common.saved");

      vm.askResetAffiliateUser({ user_id: 10 });
      expect(vm.affiliateConfirmDialog.message).toContain("#10");
      vm.cancelAffiliateConfirm();
      expect(vm.affiliateConfirmDialog.show).toBe(false);
    } finally {
      vi.useRealTimers();
      wrapper.unmount();
    }
  });
});

describe("admin SettingsView wechat connect controls", () => {
  beforeEach(() => {
    getSettings.mockReset();
    updateSettings.mockReset();
    getWebSearchEmulationConfig.mockReset();
    updateWebSearchEmulationConfig.mockReset();
    getAdminApiKey.mockReset();
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getOverloadCooldownSettings.mockReset();
    updateOverloadCooldownSettings.mockReset();
    getRateLimit429CooldownSettings.mockReset();
    updateRateLimit429CooldownSettings.mockReset();
    getStreamTimeoutSettings.mockReset();
    updateStreamTimeoutSettings.mockReset();
    getRectifierSettings.mockReset();
    updateRectifierSettings.mockReset();
    getBetaPolicySettings.mockReset();
    updateBetaPolicySettings.mockReset();
    getGroups.mockReset();
    listProxies.mockReset();
    getProviders.mockReset();
    updateProvider.mockReset();
    createProvider.mockReset();
    deleteProvider.mockReset();
    fetchPublicSettings.mockReset();
    clearPublicSettingsCache.mockReset();
    adminSettingsFetch.mockReset();
    showError.mockReset();
    showSuccess.mockReset();

    getSettings.mockResolvedValue({
      ...baseSettingsResponse,
      payment_visible_method_wxpay_source: "official_wxpay",
    });
    updateSettings.mockImplementation(async (payload) => ({
      ...baseSettingsResponse,
      payment_visible_method_wxpay_source: "official_wxpay",
      ...payload,
    }));
    getWebSearchEmulationConfig.mockResolvedValue({
      enabled: false,
      providers: [],
    });
    updateWebSearchEmulationConfig.mockResolvedValue({
      enabled: false,
      providers: [],
    });
    getAdminApiKey.mockResolvedValue({
      exists: false,
      masked_key: "",
    });
    getOverloadCooldownSettings.mockResolvedValue({
      enabled: true,
      cooldown_minutes: 10,
    });
    updateOverloadCooldownSettings.mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockResolvedValue({
      enabled: true,
      cooldown_seconds: 5,
    });
    updateRateLimit429CooldownSettings.mockImplementation(async (payload) => payload);
    getStreamTimeoutSettings.mockResolvedValue({
      enabled: true,
      action: "temp_unsched",
      temp_unsched_minutes: 5,
      threshold_count: 3,
      threshold_window_minutes: 10,
    });
    getRectifierSettings.mockResolvedValue({
      enabled: true,
      thinking_signature_enabled: true,
      thinking_budget_enabled: true,
      apikey_signature_enabled: false,
      apikey_signature_patterns: [],
    });
    getBetaPolicySettings.mockResolvedValue({
      rules: [],
    });
    updateBetaPolicySettings.mockImplementation(async payload => payload);
    getGroups.mockResolvedValue([]);
    listProxies.mockResolvedValue({
      items: [],
    });
    getProviders.mockResolvedValue({
      data: [],
    });
    fetchPublicSettings.mockResolvedValue(undefined);
    adminSettingsFetch.mockResolvedValue(undefined);
  });

  it("loads and echoes WeChat Connect fields from the backend payload", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    expect(
      (
        wrapper.get('[data-testid="wechat-connect-mp-app-id"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("wx-app-id-123");
    expect(
      (
        wrapper.get('[data-testid="wechat-connect-open-enabled"]')
          .element as HTMLInputElement
      ).checked,
    ).toBe(false);
    expect(
      (
        wrapper.get('[data-testid="wechat-connect-mp-enabled"]')
          .element as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(wrapper.find('[data-testid="wechat-connect-scopes"]').exists()).toBe(
      false,
    );
    expect(
      wrapper
        .get('[data-testid="wechat-connect-mp-app-secret"]')
        .attributes("placeholder"),
    ).toContain("密钥已配置");
    expect(
      (
        wrapper.get('[data-testid="wechat-connect-frontend-redirect-url"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("/auth/wechat/callback");
  });

  it("links GitHub OAuth Apps guide to GitHub developer settings", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      github_oauth_enabled: true,
    });

    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    const link = wrapper.get('[data-testid="github-oauth-apps-guide-link"]');
    expect(link.text()).toContain("OAuth Apps");
    expect(link.attributes("href")).toBe("https://github.com/settings/developers");
    expect(link.attributes("target")).toBe("_blank");
    expect(link.attributes("rel")).toContain("noopener");
  });

  it("saves WeChat Connect fields using the backend contract and clears the secret after save", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);

    await wrapper
      .get('[data-testid="wechat-connect-mp-app-id"]')
      .setValue("wx-app-id-updated");
    await wrapper
      .get('[data-testid="wechat-connect-mp-app-secret"]')
      .setValue("new-secret");
    await wrapper
      .get('[data-testid="wechat-connect-open-enabled"]')
      .setValue(true);
    await wrapper
      .get('[data-testid="wechat-connect-mp-enabled"]')
      .setValue(true);
    await wrapper
      .get('[data-testid="wechat-connect-redirect-url"]')
      .setValue("https://admin.example.com/api/v1/auth/oauth/wechat/callback");
    await wrapper
      .get('[data-testid="wechat-connect-frontend-redirect-url"]')
      .setValue("/auth/wechat/callback");
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        wechat_connect_enabled: true,
        wechat_connect_app_id: "wx-app-id-updated",
        wechat_connect_open_enabled: true,
        wechat_connect_mp_enabled: true,
        wechat_connect_mp_app_id: "wx-app-id-updated",
        wechat_connect_mp_app_secret: "new-secret",
        wechat_connect_redirect_url:
          "https://admin.example.com/api/v1/auth/oauth/wechat/callback",
        wechat_connect_frontend_redirect_url: "/auth/wechat/callback",
      }),
    );
    expect(
      (
        wrapper.get('[data-testid="wechat-connect-mp-app-secret"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("");
    expect(
      wrapper
        .get('[data-testid="wechat-connect-mp-app-secret"]')
        .attributes("placeholder"),
    ).toContain("密钥已配置");
  });

  it("collapses auth source defaults until the source is enabled", async () => {
    const wrapper = mountView();

    await flushPromises();
    await openUsersTab(wrapper);

    expect(
      (
        wrapper.get('[data-testid="auth-source-email-enabled"]')
          .element as HTMLInputElement
      ).checked,
    ).toBe(false);
    expect(
      wrapper.find('[data-testid="auth-source-email-panel"]').exists(),
    ).toBe(false);
    expect(wrapper.text()).not.toContain("注册即授权");

    await wrapper
      .get('[data-testid="auth-source-email-enabled"]')
      .setValue(true);

    expect(
      wrapper.find('[data-testid="auth-source-email-panel"]').exists(),
    ).toBe(true);
    expect(wrapper.text()).toContain("首次绑定时授权");
  });

  it("preserves optional OIDC compatibility flags instead of forcing them on save", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      oidc_connect_enabled: true,
      oidc_connect_use_pkce: false,
      oidc_connect_validate_id_token: false,
    });

    const wrapper = mountView();

    await flushPromises();
    await openSecurityTab(wrapper);
    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        oidc_connect_use_pkce: false,
        oidc_connect_validate_id_token: false,
      }),
    );
  });

  it("normalizes registration email suffix tags through input, paste, keyboard and removal", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openSecurityTab(wrapper);
      const input = wrapper.get(
        'input[placeholder="admin.settings.registration.emailSuffixWhitelistPlaceholder"]',
      );
      await input.setValue(" @Example.COM ");
      expect((input.element as HTMLInputElement).value).toBe("example.com");
      await input.trigger("keydown", { key: "Enter" });
      expect(vm.registrationEmailSuffixWhitelistTags).toEqual(["example.com"]);

      await input.setValue("foo.com");
      await input.trigger("blur");
      expect(vm.registrationEmailSuffixWhitelistTags).toEqual(["example.com", "foo.com"]);

      const paste = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(paste, "clipboardData", {
        value: { getData: () => "bar.com, *.EDU.cn, bar.com, !!!" },
      });
      input.element.dispatchEvent(paste);
      await nextTick();
      expect(vm.registrationEmailSuffixWhitelistTags).toEqual([
        "example.com",
        "foo.com",
        "bar.com",
        "*.edu.cn",
      ]);

      const fooTag = wrapper.findAll("span").find(
        span => span.text() === "foo.com" && span.find("button").exists(),
      )!;
      await fooTag.get("button").trigger("click");
      expect(vm.registrationEmailSuffixWhitelistTags).toEqual([
        "example.com",
        "bar.com",
        "*.edu.cn",
      ]);

      await input.setValue("EXAMPLE.com");
      await input.trigger("keydown", { key: "Enter" });
      expect(vm.registrationEmailSuffixWhitelistTags).toEqual([
        "example.com",
        "bar.com",
        "*.edu.cn",
      ]);

      await input.setValue("compose.com");
      const composing = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
      Object.defineProperty(composing, "isComposing", { value: true });
      input.element.dispatchEvent(composing);
      await nextTick();
      expect(vm.registrationEmailSuffixWhitelistTags).toHaveLength(3);
      await input.setValue("");

      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          registration_email_suffix_whitelist: ["@example.com", "@bar.com", "*.edu.cn"],
        }),
      );
    } finally {
      wrapper.unmount();
    }
  });

  it("fills all OAuth redirect URLs from the configured API base URL", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      api_base_url: "https://api.example.com/",
      linuxdo_connect_enabled: true,
      github_oauth_enabled: true,
      google_oauth_enabled: true,
      oidc_connect_enabled: true,
    });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openSecurityTab(wrapper);

      await wrapper.findAll("button").find(button => button.text().includes("admin.settings.linuxdo.quickSetCopy"))!.trigger("click");
      await wrapper.findAll("button").find(button => button.text().includes("使用当前站点生成并复制"))!.trigger("click");
      await wrapper.findAll("button").find(button => button.text().includes("admin.settings.oidc.quickSetCopy"))!.trigger("click");
      const emailButtons = wrapper.findAll("button").filter(button => button.text() === "Generate and copy" || button.text() === "生成并复制");
      expect(emailButtons).toHaveLength(2);
      await emailButtons[0].trigger("click");
      await emailButtons[1].trigger("click");
      await flushPromises();

      expect(vm.form.linuxdo_connect_redirect_url).toBe("https://api.example.com/api/v1/auth/oauth/linuxdo/callback");
      expect(vm.form.github_oauth_redirect_url).toBe("https://api.example.com/api/v1/auth/oauth/github/callback");
      expect(vm.form.google_oauth_redirect_url).toBe("https://api.example.com/api/v1/auth/oauth/google/callback");
      expect(vm.form.wechat_connect_redirect_url).toBe("https://api.example.com/api/v1/auth/oauth/wechat/callback");
      expect(vm.form.oidc_connect_redirect_url).toBe("https://api.example.com/api/v1/auth/oauth/oidc/callback");
    } finally {
      wrapper.unmount();
    }
  });

  it("applies beta policy presets and quick patterns and saves cleaned rules", async () => {
    getBetaPolicySettings.mockResolvedValueOnce({
      rules: [{
        beta_token: "context-1m-2025-08-07",
        action: "filter",
        scope: "all",
        error_message: "",
        model_whitelist: [],
        fallback_action: "pass",
      }],
    });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      await wrapper.findAll("button").find(button => button.text().includes("admin.settings.betaPolicy.presetOpusOnly"))!.trigger("click");
      expect(vm.betaPolicyForm.rules[0]).toMatchObject({
        action: "pass",
        model_whitelist: ["claude-opus-4-6"],
        fallback_action: "filter",
      });
      await wrapper.findAll("button").find(button => button.text() === "claude-sonnet-*")!.trigger("click");
      const betaCard = wrapper.findAll("h2").find(h => h.text().includes("admin.settings.betaPolicy.title"))!.element.closest(".card")!;
      Array.from(betaCard.querySelectorAll<HTMLButtonElement>("button"))
        .find(button => button.textContent?.includes("admin.settings.betaPolicy.addModelPattern"))!
        .click();
      await nextTick();
      expect(vm.betaPolicyForm.rules[0].model_whitelist).toEqual(["claude-opus-4-6", "claude-sonnet-*", ""]);
      Array.from(betaCard.querySelectorAll<HTMLButtonElement>("button"))
        .find(button => button.textContent?.includes("common.save"))!
        .click();
      await flushPromises();

      expect(updateBetaPolicySettings).toHaveBeenCalledWith({
        rules: [{
          beta_token: "context-1m-2025-08-07",
          action: "pass",
          scope: "all",
          error_message: "",
          model_whitelist: ["claude-opus-4-6", "claude-sonnet-*"],
          fallback_action: "filter",
          fallback_error_message: undefined,
        }],
      });
      expect(showSuccess).toHaveBeenCalledWith("admin.settings.betaPolicy.saved");
    } finally {
      wrapper.unmount();
    }
  });

  it("adds and saves normalized OpenAI fast policy rules with model patterns", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      openai_fast_policy_settings: {
        rules: [{
          service_tier: "priority",
          action: "filter",
          scope: "all",
          user_ids: [1],
          error_message: "",
          model_whitelist: [],
          fallback_action: "pass",
          fallback_error_message: "",
        }],
      },
    });
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      await openGatewayTab(wrapper);
      expect(wrapper.text()).toContain("全部模型");
      expect(wrapper.text()).toContain("过滤");

      await wrapper.findAll("button").find(button => button.text().includes("admin.settings.openaiFastPolicy.addRule"))!.trigger("click");
      expect(vm.openaiFastPolicyForm.rules).toHaveLength(2);
      await wrapper.findAll("button").find(button => button.text().includes("admin.settings.openaiFastPolicy.addModelPattern"))!.trigger("click");
      const patternInput = wrapper.get('input[placeholder="admin.settings.openaiFastPolicy.modelPatternPlaceholder"]');
      await patternInput.setValue(" gpt-5* ");
      vm.addOpenAIFastPolicyModelPattern(vm.openaiFastPolicyForm.rules[0]);
      await nextTick();

      Object.assign(vm.openaiFastPolicyForm.rules[1], {
        service_tier: "priority",
        action: "block",
        scope: "oauth",
        user_ids: [7],
        error_message: "fast blocked",
        fallback_action: "pass",
      });

      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({
        openai_fast_policy_settings: {
          rules: [
            {
              service_tier: "priority",
              action: "filter",
              scope: "all",
              user_ids: [1],
              error_message: undefined,
              model_whitelist: ["gpt-5*"],
              fallback_action: "pass",
              fallback_error_message: undefined,
            },
            {
              service_tier: "priority",
              action: "block",
              scope: "oauth",
              user_ids: [7],
              error_message: "fast blocked",
              model_whitelist: undefined,
              fallback_action: undefined,
              fallback_error_message: undefined,
            },
          ],
        },
      }));
    } finally {
      wrapper.unmount();
    }
  });

  it("switches WeChat connect modes and writes redirect URLs", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      vm.form.wechat_connect_open_enabled = false;
      vm.form.wechat_connect_mp_enabled = true;
      vm.form.wechat_connect_mobile_enabled = true;
      vm.syncWeChatConnectMode("mobile");
      expect(vm.form.wechat_connect_mp_enabled).toBe(false);
      expect(vm.form.wechat_connect_mobile_enabled).toBe(true);

      vm.form.wechat_connect_mp_enabled = true;
      vm.form.wechat_connect_mobile_enabled = true;
      vm.syncWeChatConnectMode("open");
      expect(vm.form.wechat_connect_mobile_enabled).toBe(false);
      expect(vm.form.wechat_connect_mp_enabled).toBe(true);

      vm.handleWeChatMPEnabledChange(false);
      expect(vm.form.wechat_connect_mp_enabled).toBe(false);
      vm.handleWeChatMobileEnabledChange(true);
      expect(vm.form.wechat_connect_mobile_enabled).toBe(true);
      expect(vm.form.wechat_connect_mp_enabled).toBe(false);
      vm.handleWeChatMPEnabledChange(true);
      expect(vm.form.wechat_connect_mp_enabled).toBe(true);
      expect(vm.form.wechat_connect_mobile_enabled).toBe(false);
      vm.handleWeChatOpenEnabledChange(false);
      vm.handleWeChatOpenEnabledChange(true);
      expect(vm.form.wechat_connect_open_enabled).toBe(true);

      vm.form.api_base_url = "https://admin.example.test";
      await vm.setAndCopyWeChatRedirectUrl();
      expect(vm.form.wechat_connect_redirect_url).toBe("https://admin.example.test/api/v1/auth/oauth/wechat/callback");
    } finally {
      wrapper.unmount();
    }
  });
});

describe("admin SettingsView platform quota matrix", () => {
  let removeStyles: () => void;
  // Compile the real production stylesheet without treating fixture build time
  // as a UI response SLA; keep every computed-layout assertion unchanged.
  beforeAll(async () => { removeStyles = await installAppStyles(); }, 30000);
  afterAll(() => removeStyles?.());

  beforeEach(() => {
    getSettings.mockReset();
    updateSettings.mockReset();
    getWebSearchEmulationConfig.mockReset();
    updateWebSearchEmulationConfig.mockReset();
    getAdminApiKey.mockReset();
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getOverloadCooldownSettings.mockReset();
    updateOverloadCooldownSettings.mockReset();
    getRateLimit429CooldownSettings.mockReset();
    updateRateLimit429CooldownSettings.mockReset();
    getStreamTimeoutSettings.mockReset();
    updateStreamTimeoutSettings.mockReset();
    getRectifierSettings.mockReset();
    updateRectifierSettings.mockReset();
    getBetaPolicySettings.mockReset();
    updateBetaPolicySettings.mockReset();
    getGroups.mockReset();
    listProxies.mockReset();
    getProviders.mockReset();
    updateProvider.mockReset();
    createProvider.mockReset();
    deleteProvider.mockReset();
    fetchPublicSettings.mockReset();
    clearPublicSettingsCache.mockReset();
    adminSettingsFetch.mockReset();
    showError.mockReset();
    showSuccess.mockReset();
    localeRef.value = "zh-CN";

    getSettings.mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockImplementation(async (payload) => ({
      ...baseSettingsResponse,
      ...payload,
    }));
    getWebSearchEmulationConfig.mockResolvedValue({ enabled: false, providers: [] });
    updateWebSearchEmulationConfig.mockResolvedValue({ enabled: false, providers: [] });
    getAdminApiKey.mockResolvedValue({ exists: false, masked_key: "" });
    getOverloadCooldownSettings.mockResolvedValue({});
    getRateLimit429CooldownSettings.mockResolvedValue({});
    updateRateLimit429CooldownSettings.mockResolvedValue({});
    getStreamTimeoutSettings.mockResolvedValue({});
    getRectifierSettings.mockResolvedValue({});
    getBetaPolicySettings.mockResolvedValue({});
    getGroups.mockResolvedValue([]);
    listProxies.mockResolvedValue({ items: [] });
    getProviders.mockResolvedValue({ data: [] });
  });

  it("从 baseSettings 加载默认平台配额数据并在 Users tab 渲染 6 平台行", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openUsersTab(wrapper);

    expect(getSettings).toHaveBeenCalled();

    const html = wrapper.html();
    // 表格行的平台字段：font-mono 渲染纯英文 platform key
    expect(html).toContain("anthropic");
    expect(html).toContain("openai");
    expect(html).toContain("gemini");
    expect(html).toContain("antigravity");
    expect(html).toContain("typesafe");
  });

  it("全局及七种认证来源的限额表格保留一致的左右留白，并将平台名称与输入框垂直对齐", async () => {
    // User audit: the default matrix and every signup source must have an
    // inset of at least 12px; header and input cells share the same inset.
    const wrapper = mountView();
    document.body.appendChild(wrapper.element);
    try {
      await flushPromises();
      await openUsersTab(wrapper);
      // These independent fixture toggles can share one Vue render; the
      // assertions below still inspect every source's actual rendered table.
      await Promise.all(["email", "linuxdo", "oidc", "wechat", "github", "google", "dingtalk"].map(source =>
        wrapper.get(`[data-testid="auth-source-${source}-enabled"]`).setValue(true),
      ));
      const tables = wrapper.findAll("table").filter(table => table.find("thead th").text() === "平台");
      expect(tables).toHaveLength(8);
      // Styles do not change during measurement. Resolve rem once and read
      // each header once instead of rescanning the production stylesheet for
      // the same root/header on every body cell.
      const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const paddingPixels = (value: string) => value.endsWith("rem")
        ? Number.parseFloat(value) * rootFontSize
        : cssPixels(value);
      const sides = ["paddingLeft", "paddingRight"] as const;
      for (const table of tables) {
        const headers = table.findAll("thead th");
        expect(headers.map(cell => cell.text())).toEqual(["平台", "日限额 (USD)", "周限额 (USD)", "月限额 (USD, 30天滚动)"]);
        const headerPaddings = headers.map(header => {
          const style = getComputedStyle(header.element);
          return sides.map(side => paddingPixels(style[side]));
        });
        for (const row of table.findAll("tbody tr")) {
          expect(getComputedStyle(row.element).verticalAlign).toBe("middle");
          const cells = row.findAll("td");
          expect(cells).toHaveLength(4);
          cells.forEach((cell, index) => {
            const cellStyle = getComputedStyle(cell.element);
            for (const [sideIndex, side] of sides.entries()) {
              const padding = paddingPixels(cellStyle[side]);
              expect(padding).toBeGreaterThanOrEqual(12);
              expect(headerPaddings[index][sideIndex]).toBe(padding);
            }
          });
        }
      }
    } finally { wrapper.unmount(); }
  }, 30_000); // All platform rows in eight real styled tables share container CPU with Go checks.

  it("调整表格后七种认证来源仍分别保存日周月限额，0 与留空保持不同语义", async () => {
    const sources = ["email", "linuxdo", "oidc", "wechat", "github", "google", "dingtalk"];
    const wrapper = mountView();
    try {
      await flushPromises();
      await openUsersTab(wrapper);
      for (const [index, source] of sources.entries()) {
        await wrapper.get(`[data-testid="auth-source-${source}-enabled"]`).setValue(true);
        const table = wrapper.get(`[data-testid="auth-source-${source}-panel"] table`);
        const row = table.findAll("tbody tr").find(row => row.get("td").text() === "openai");
        expect(row).toBeDefined();
        const inputs = row!.findAll('input[type="number"]');
        expect(inputs).toHaveLength(3);
        await inputs[0].setValue(String(index + 1.25));
        await inputs[1].setValue("0");
        await inputs[2].setValue("");
      }
      await wrapper.get("form").trigger("submit.prevent");
      await flushPromises();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      const payload = updateSettings.mock.calls[0][0];
      sources.forEach((source, index) => {
        expect(payload[`auth_source_default_${source}_platform_quotas`].openai).toEqual({
          daily: index + 1.25, weekly: 0, monthly: null,
        });
      });
      expect(payload.default_platform_quotas.openai).toEqual({ daily: null, weekly: 12.5, monthly: null });
    } finally { wrapper.unmount(); }
  });

  it("保存时 updateSettings payload 应包含嵌套 default_platform_quotas 对象（含全 6 平台）", async () => {
    const wrapper = mountView();
    await flushPromises();
    await openUsersTab(wrapper);

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    expect(updateSettings).toHaveBeenCalled();
    const lastCallArgs = updateSettings.mock.calls.at(-1);
    expect(lastCallArgs).toBeDefined();
    const payload = lastCallArgs![0] as Record<string, unknown>;

    // 应携带嵌套对象，而非扁平字段
    expect(payload).toHaveProperty("default_platform_quotas");
    const quotas = payload["default_platform_quotas"] as Record<string, unknown>;
    const platforms = ["anthropic", "openai", "gemini", "antigravity", "grok", "typesafe"];
    for (const p of platforms) {
      expect(quotas).toHaveProperty(p);
      const pq = quotas[p] as Record<string, unknown>;
      expect(pq).toHaveProperty("daily");
      expect(pq).toHaveProperty("weekly");
      expect(pq).toHaveProperty("monthly");
    }

    // 不应存在旧扁平字段
    expect(payload).not.toHaveProperty("default_platform_quota_anthropic_daily");
    expect(payload).not.toHaveProperty("default_platform_quota_openai_weekly");
  });

  it("预置 ollama_cloud/kimi 等新平台默认配额后不做修改直接保存，payload 仍包含（整体替换不丢行）", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      default_platform_quotas: {
        anthropic:   { daily: 5, weekly: null, monthly: null },
        ollama_cloud: { daily: 3, weekly: 30, monthly: 300 },
        kimi:         { daily: 1, weekly: null, monthly: null },
        zhipu:        { daily: null, weekly: 2, monthly: null },
        deepseek:     { daily: null, weekly: null, monthly: 4 },
        minimax:      { daily: 0.5, weekly: null, monthly: null },
        opencode_go:  { daily: 0.6, weekly: 6, monthly: 60 },
      },
    });

    const wrapper = mountView();
    await flushPromises();
    await openUsersTab(wrapper);

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    const payload = updateSettings.mock.calls.at(-1)![0] as Record<string, unknown>;
    const quotas = payload["default_platform_quotas"] as Record<string, Record<string, unknown>>;

    // 整体替换语义下，这些平台配额行必须原样出现在提交 payload 中
    expect(quotas["ollama_cloud"]).toEqual({ daily: 3, weekly: 30, monthly: 300 });
    expect(quotas["kimi"]).toEqual({ daily: 1, weekly: null, monthly: null });
    expect(quotas["zhipu"]).toEqual({ daily: null, weekly: 2, monthly: null });
    expect(quotas["deepseek"]).toEqual({ daily: null, weekly: null, monthly: 4 });
    expect(quotas["minimax"]).toEqual({ daily: 0.5, weekly: null, monthly: null });
    expect(quotas["opencode_go"]).toEqual({ daily: 0.6, weekly: 6, monthly: 60 });
    // 已知平台不受影响
    expect(quotas["anthropic"]).toEqual({ daily: 5, weekly: null, monthly: null });
  });

  it("加载后 form.default_platform_quotas 含全 6 平台，从嵌套 JSON 正确读取数值", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      default_platform_quotas: {
        anthropic: { daily: 5, weekly: null, monthly: null },
        openai:    { daily: null, weekly: 12.5, monthly: null },
        // gemini / antigravity 缺失 → 应被归一化为全 null
      },
    });

    const wrapper = mountView();
    await flushPromises();
    await openUsersTab(wrapper);

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    const payload = updateSettings.mock.calls.at(-1)![0] as Record<string, unknown>;
    const quotas = payload["default_platform_quotas"] as Record<string, Record<string, unknown>>;

    expect(quotas["anthropic"]?.["daily"]).toBe(5);
    expect(quotas["openai"]?.["weekly"]).toBe(12.5);
    // 缺失平台应补全为 null
    expect(quotas["gemini"]).toEqual({ daily: null, weekly: null, monthly: null });
    expect(quotas["antigravity"]).toEqual({ daily: null, weekly: null, monthly: null });
    expect(quotas["typesafe"]).toEqual({ daily: null, weekly: null, monthly: null });
  });

  it("空输入（v-model.number 产出 \"\"）在提交时清洗为 null 而非空字符串", async () => {
    // 模拟后端返回带有 anthropic daily 值的配额
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      default_platform_quotas: {
        anthropic: { daily: 10, weekly: null, monthly: null },
        openai:    { daily: null, weekly: null, monthly: null },
        gemini:    { daily: null, weekly: null, monthly: null },
        antigravity: { daily: null, weekly: null, monthly: null },
      },
    });

    const wrapper = mountView();
    await flushPromises();
    await openUsersTab(wrapper);

    // 找到 anthropic daily 输入框并清空（模拟用户删除值）
    const inputs = wrapper.findAll('input[type="number"]');
    const anthropicDailyInput = inputs.find((i) => {
      const parent = i.element.closest("tr");
      return parent?.textContent?.includes("anthropic");
    });

    if (anthropicDailyInput) {
      // 设置为空字符串，模拟 v-model.number 在清空时产出 ""
      await anthropicDailyInput.setValue("");
    }

    await wrapper.find("form").trigger("submit.prevent");
    await flushPromises();

    const payload = updateSettings.mock.calls.at(-1)![0] as Record<string, unknown>;
    const quotas = payload["default_platform_quotas"] as Record<string, Record<string, unknown>>;
    // 不管输入是什么，提交值应为 null（而非 "" 或 NaN）
    expect(quotas["anthropic"]?.["daily"]).toBe(null);
  });
});

describe("admin SettingsView interactive form coverage", () => {
  beforeEach(() => {
    getSettings.mockReset().mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockReset().mockResolvedValue({});
    getWebSearchEmulationConfig.mockReset().mockResolvedValue({
      enabled: true,
      providers: [
        {
          type: "tavily",
          api_key: "",
          api_key_configured: true,
          quota_limit: 1000,
          quota_used: 10,
          proxy_id: null,
          subscribed_at: "",
        },
      ],
    });
    updateWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: true, providers: [] });
    getAdminApiKey.mockReset().mockResolvedValue({ exists: false, masked_key: "" });
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getGroups.mockReset().mockResolvedValue([]);
    getProviders.mockReset().mockResolvedValue({ data: [] });
    listProxies.mockReset().mockResolvedValue({ items: [] });
    getOverloadCooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_minutes: 10 });
    updateOverloadCooldownSettings.mockReset().mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_seconds: 5 });
    updateRateLimit429CooldownSettings.mockReset().mockImplementation(async payload => payload);
    getStreamTimeoutSettings.mockReset().mockResolvedValue({ enabled: true, action: "temp_unsched", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
    updateStreamTimeoutSettings.mockReset().mockImplementation(async payload => payload);
    getRectifierSettings.mockReset().mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: [] });
    updateRectifierSettings.mockReset().mockImplementation(async payload => payload);
    getBetaPolicySettings.mockReset().mockResolvedValue({ rules: [] });
    updateBetaPolicySettings.mockReset().mockImplementation(async payload => payload);
    showError.mockReset();
    showSuccess.mockReset();
  });

  it("edits every settings control and blocks an invalid combined draft from persisting", async () => {
    const wrapper = mountView();
    try {
      await flushPromises();
      const form = wrapper.get("form");

      const toggled = new WeakSet<Element>();
      for (let pass = 0; pass < 4; pass += 1) {
        const boxes = form.findAll('input[type="checkbox"]');
        let changed = false;
        for (const box of boxes) {
          if (toggled.has(box.element) || box.attributes("disabled") !== undefined) continue;
          toggled.add(box.element);
          const input = box.element as HTMLInputElement;
          await box.setValue(!input.checked);
          changed = true;
        }
        if (!changed) break;
        await nextTick();
        await flushPromises();
      }

      const edited = new WeakSet<Element>();
      for (let pass = 0; pass < 3; pass += 1) {
        const controls = form.findAll("input, textarea, select");
        let changed = false;
        for (const control of controls) {
          if (edited.has(control.element)) continue;
          if (control.attributes("disabled") !== undefined || control.attributes("readonly") !== undefined) continue;
          const el = control.element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
          const tag = el.tagName.toLowerCase();
          if (tag === "input") {
            const input = el as HTMLInputElement;
            if (["checkbox", "radio", "file", "color", "hidden", "submit", "button"].includes(input.type)) continue;
            edited.add(control.element);
            if (input.type === "number") {
              const min = input.min !== "" ? Number(input.min) : Number.NEGATIVE_INFINITY;
              const max = input.max !== "" ? Number(input.max) : Number.POSITIVE_INFINITY;
              const step = input.step && input.step !== "any" ? Number(input.step) : 1;
              const current = input.value === "" ? Number.NaN : Number(input.value);
              let next = Number.isFinite(current) ? current + (Number.isFinite(step) ? step : 1) : 1;
              if (Number.isFinite(min) && next < min) next = min;
              if (Number.isFinite(max) && next > max) next = Number.isFinite(min) ? min : max;
              if (next === current) next = current === 0 ? 1 : 0;
              await control.setValue(String(Number(next.toFixed(6))));
            } else if (input.type === "date") {
              edited.add(control.element);
              await control.setValue("2026-02-03");
            } else if (input.type === "time") {
              edited.add(control.element);
              await control.setValue("12:34");
            } else if (input.type === "url") {
              edited.add(control.element);
              await control.setValue("https://admin.example.test/settings");
            } else if (input.type === "email") {
              edited.add(control.element);
              await control.setValue("operator@example.test");
            } else {
              edited.add(control.element);
              await control.setValue("updated-value");
            }
          } else if (tag === "textarea") {
            edited.add(control.element);
            await control.setValue("updated-text");
          } else {
            const select = el as HTMLSelectElement;
            const options = Array.from(select.options).filter(option => !option.disabled);
            if (options.length === 0) continue;
            edited.add(control.element);
            const choice = options.find(option => option.value !== select.value) ?? options[0];
            await control.setValue(choice.value);
          }
          changed = true;
          await nextTick();
        }
        if (!changed) break;
        await flushPromises();
      }

      const providerButtons = wrapper.findAll('[data-testid="captcha-provider-tencent"], [data-testid="captcha-provider-aliyun"]');
      for (const button of providerButtons) await button.trigger("click");
      await flushPromises();

      // Representative edits are observable in the rendered controls.
      const editedTextInputs = form.findAll("input").filter(input => input.element.value === "updated-value");
      expect(editedTextInputs.length).toBeGreaterThan(0);

      await form.trigger("submit.prevent");
      await flushPromises();
      // The combined invalid draft is rejected before any backend write.
      expect(updateSettings).not.toHaveBeenCalled();
      expect(showError).toHaveBeenCalledWith("admin.settings.features.affiliate.fxInvalid");
    } finally {
      wrapper.unmount();
    }
  }, 30000);
});

describe("admin SettingsView web search and policy interactions", () => {
  beforeEach(() => {
    getSettings.mockReset().mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockReset().mockResolvedValue({});
    getWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    updateWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: true, providers: [] });
    getGroups.mockReset().mockResolvedValue([]);
    getProviders.mockReset().mockResolvedValue({ data: [] });
    listProxies.mockReset().mockResolvedValue({ items: [] });
    getOverloadCooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_minutes: 10 });
    updateOverloadCooldownSettings.mockReset().mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_seconds: 5 });
    updateRateLimit429CooldownSettings.mockReset().mockImplementation(async payload => payload);
    getStreamTimeoutSettings.mockReset().mockResolvedValue({ enabled: true, action: "temp_unsched", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
    updateStreamTimeoutSettings.mockReset().mockImplementation(async payload => payload);
    getRectifierSettings.mockReset().mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: [] });
    updateRectifierSettings.mockReset().mockImplementation(async payload => payload);
    getBetaPolicySettings.mockReset().mockResolvedValue({ rules: [] });
    updateBetaPolicySettings.mockReset().mockImplementation(async payload => payload);
    showError.mockReset();
    showSuccess.mockReset();
  });

  it("expands, edits, tests, resets, and removes web search providers", async () => {
    getWebSearchEmulationConfig.mockResolvedValue({
      enabled: true,
      providers: [
        { type: "tavily", api_key: "", api_key_configured: true, quota_limit: 1000, quota_used: 950, subscribed_at: 1700000000, proxy_id: null },
        { type: "brave", api_key: "brave-secret", api_key_configured: false, quota_limit: 100, quota_used: 75, subscribed_at: null, proxy_id: null },
        { type: "brave", api_key: "", api_key_configured: false, quota_limit: null, quota_used: 0, subscribed_at: null, proxy_id: null }
      ]
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const testWebSearch = vi.mocked((adminAPI.settings as any).testWebSearchEmulation);
    const resetWebSearchUsage = vi.mocked((adminAPI.settings as any).resetWebSearchUsage);
    resetWebSearchUsage.mockReset().mockResolvedValue({});
    testWebSearch.mockReset();
    const wrapper = mountView();
    try {
      await flushPromises();
      const section = wrapper.findAll(".card").find(card => card.text().includes("admin.settings.webSearchEmulation.title"));
      expect(section).toBeDefined();

      const headers = section!.findAll(".cursor-pointer");
      expect(headers.length).toBeGreaterThanOrEqual(2);
      await headers[0].trigger("click");
      await nextTick();

      const showHide = section!.findAll("button").find(btn =>
        (btn.attributes("title") || "").includes("admin.settings.webSearchEmulation.showApiKey") ||
        (btn.attributes("title") || "").includes("admin.settings.webSearchEmulation.hideApiKey")
      );
      expect(showHide).toBeDefined();
      await showHide!.trigger("click");
      await nextTick();

      const apiKeyInput = section!.findAll("input").find(input =>
        ((input.element as HTMLInputElement).type === "password" || (input.element as HTMLInputElement).type === "text") &&
        input.attributes("placeholder") !== undefined
      );
      expect(apiKeyInput).toBeDefined();
      await apiKeyInput!.setValue("search-secret");
      await nextTick();
      const copyButton = section!.findAll("button").find(btn =>
        (btn.attributes("title") || "").includes("admin.settings.webSearchEmulation.copyApiKey")
      );
      expect(copyButton).toBeDefined();
      await copyButton!.trigger("click");
      await flushPromises();
      expect(writeText).toHaveBeenCalledWith("search-secret");
      expect(showSuccess).toHaveBeenCalledWith("admin.settings.webSearchEmulation.copied");

      writeText.mockRejectedValueOnce(new Error("clipboard failed"));
      await copyButton!.trigger("click");
      await flushPromises();
      expect(showError).toHaveBeenCalled();

      const providerSelect = section!.findAll("select").find(select =>
        Array.from((select.element as HTMLSelectElement).options).some(option => option.value === "brave")
      );
      expect(providerSelect).toBeDefined();
      await providerSelect!.setValue("brave");
      const quotaInput = section!.findAll('input[type="number"]').find(input =>
        (input.element as HTMLInputElement).placeholder === "∞" || (input.element as HTMLInputElement).value === "1000"
      );
      if (quotaInput) await quotaInput.setValue("200");

      const resetButton = section!.findAll("button").find(btn => btn.text().includes("admin.settings.webSearchEmulation.resetUsage"));
      expect(resetButton).toBeDefined();
      confirmSpy.mockReturnValueOnce(false);
      await resetButton!.trigger("click");
      await flushPromises();
      expect(resetWebSearchUsage).not.toHaveBeenCalled();
      confirmSpy.mockReturnValue(true);
      resetWebSearchUsage.mockRejectedValueOnce(new Error("reset failed"));
      await resetButton!.trigger("click");
      await flushPromises();
      expect(showError).toHaveBeenCalled();
      await resetButton!.trigger("click");
      await flushPromises();
      expect(resetWebSearchUsage).toHaveBeenCalledWith({ provider_type: "brave" });

      const addProvider = section!.findAll("button").find(btn => btn.text().includes("admin.settings.webSearchEmulation.addProvider"));
      expect(addProvider).toBeDefined();
      await addProvider!.trigger("click");
      await nextTick();
      const removeButtons = section!.findAll("button").filter(btn => btn.text().includes("admin.settings.webSearchEmulation.removeProvider"));
      expect(removeButtons.length).toBe(4);
      await removeButtons[removeButtons.length - 1].trigger("click");

      testWebSearch
        .mockResolvedValueOnce({ provider: "tavily", results: [{ title: "Result", url: "https://example.test", snippet: "Snippet" }] })
        .mockResolvedValueOnce({ provider: "tavily", results: [] })
        .mockRejectedValueOnce(new Error("search failed"));
      const testButton = section!.findAll("button").find(btn => btn.text().trim() === "admin.settings.webSearchEmulation.test");
      expect(testButton).toBeDefined();
      await testButton!.trigger("click");
      await nextTick();
      const dialogInput = wrapper.findAll("input").find(input =>
        input.attributes("placeholder") === "admin.settings.webSearchEmulation.testDefaultQuery"
      );
      expect(dialogInput).toBeDefined();
      await dialogInput!.setValue("grok pricing");
      const dialogTestButton = wrapper.findAll("button").filter(btn => btn.text().trim() === "admin.settings.webSearchEmulation.test").at(-1);
      expect(dialogTestButton).toBeDefined();
      await dialogTestButton!.trigger("click");
      await flushPromises();
      expect(testWebSearch).toHaveBeenCalledWith("grok pricing");
      expect(wrapper.text()).toContain("Result");
      await dialogTestButton!.trigger("click");
      await flushPromises();
      expect(wrapper.text()).toContain("admin.settings.webSearchEmulation.testNoResults");
      await dialogTestButton!.trigger("click");
      await flushPromises();
      expect(showError).toHaveBeenCalled();
      const closeButton = wrapper.findAll("button").find(btn => btn.text() === "common.close");
      expect(closeButton).toBeDefined();
      await closeButton!.trigger("click");
      await nextTick();
      expect(wrapper.find('[placeholder="admin.settings.webSearchEmulation.testDefaultQuery"]').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  }, 30000);

  it("edits Claude prompt blocks, beta/fast policy rules, captcha regions, and agreement modes through controls", async () => {
    getSettings.mockResolvedValueOnce({
      ...baseSettingsResponse,
      openai_fast_policy_settings: {
        rules: [{
          service_tier: "priority",
          action: "block",
          scope: "all",
          user_ids: [1],
          error_message: "blocked",
          model_whitelist: ["gpt-*"],
          fallback_action: "block",
          fallback_error_message: "fallback"
        }]
      },
      codex_cli_only_blacklist: JSON.stringify([{ originator: "old-client", ua_contains: ["legacy"] }]),
      codex_cli_only_whitelist: JSON.stringify([{ originator: "trusted", ua_contains: ["ok"], skip_engine_fingerprint: true }]),
      account_quota_notify_emails: [{ email: "ops@example.test", disabled: false }],
      custom_menu_items: [{ id: "m1", label: "Docs", visibility: "all", url: "/docs", icon_svg: "" }, { id: "m2", label: "Status", visibility: "all", url: "/status", icon_svg: "" }],
      custom_endpoints: [{ name: "Main", endpoint: "https://api.example.test", description: "" }]
    });
    getBetaPolicySettings.mockResolvedValueOnce({
      rules: [{
        beta_token: "context-1m-2025-08-07",
        action: "filter",
        scope: "all",
        error_message: "",
        model_whitelist: ["claude-opus-4-6"],
        fallback_action: "block",
        fallback_error_message: "fallback"
      }]
    });
    const wrapper = mountView();
    try {
      await flushPromises();

      const addBlock = wrapper.findAll("button").find(btn => btn.text().includes("admin.settings.gatewayForwarding.addSystemBlock"));
      expect(addBlock).toBeDefined();
      await addBlock!.trigger("click");
      await nextTick();
      const blockRoot = wrapper.findAll("div").find(div => div.classes().includes("rounded-lg") && div.text().includes("admin.settings.gatewayForwarding.systemBlockTitle"));
      expect(blockRoot).toBeDefined();
      const blockButtons = blockRoot!.findAll("button");
      for (const button of blockButtons) {
        if (button.attributes("disabled") === undefined) await button.trigger("click");
        await nextTick();
      }
      const blockSelects = blockRoot!.findAll("select");
      for (const select of blockSelects) {
        const options = Array.from((select.element as HTMLSelectElement).options).filter(option => !option.disabled);
        if (options.length > 1) await select.setValue(options[1].value);
      }
      const blockTextarea = blockRoot!.find("textarea");
      await blockTextarea.setValue("custom prompt block");
      await nextTick();

      const resetBlocks = wrapper.findAll("button").find(btn => btn.text().includes("admin.settings.gatewayForwarding.resetSystemBlocks"));
      if (resetBlocks) await resetBlocks.trigger("click");

      const betaCard = wrapper.findAll("h2").find(h => h.text().includes("admin.settings.betaPolicy.title"))!.element.closest(".card")!;
      const betaCardWrapper = wrapper.findAll("div").find(div => div.element === betaCard);
      expect(betaCardWrapper).toBeDefined();
      const presetButton = betaCardWrapper!.findAll("button").find(btn => btn.text().includes("admin.settings.betaPolicy.presetOpusOnly"));
      if (presetButton) await presetButton.trigger("click");
      const quickPattern = betaCardWrapper!.findAll("button").find(btn => btn.text() === "claude-sonnet-*");
      if (quickPattern) await quickPattern.trigger("click");
      const betaAdd = betaCardWrapper!.findAll("button").find(btn => btn.text().includes("admin.settings.betaPolicy.addModelPattern"));
      if (betaAdd) await betaAdd.trigger("click");
      await nextTick();
      const betaCardElement = betaCard as HTMLElement;
      const betaShrink = Array.from(betaCardElement.querySelectorAll<HTMLButtonElement>("button")).filter(btn => btn.className.includes("shrink-0"));
      for (const button of betaShrink) button.click();
      await nextTick();
      const betaSelects = betaCardWrapper!.findAll("select");
      for (const select of betaSelects) {
        const options = Array.from((select.element as HTMLSelectElement).options).filter(option => !option.disabled);
        if (options.length > 1) await select.setValue(options[1].value);
      }
      await nextTick();

      const fastCard = wrapper.findAll("h2").find(h => h.text().includes("admin.settings.openaiFastPolicy.title"))!.element.closest(".card")!;
      const fastCardWrapper = wrapper.findAll("div").find(div => div.element === fastCard);
      expect(fastCardWrapper).toBeDefined();
      const addFastRule = fastCardWrapper!.findAll("button").find(btn => btn.text().includes("admin.settings.openaiFastPolicy.addRule"));
      expect(addFastRule).toBeDefined();
      await addFastRule!.trigger("click");
      await nextTick();
      const addFastPattern = fastCardWrapper!.findAll("button").find(btn => btn.text().includes("admin.settings.openaiFastPolicy.addModelPattern"));
      expect(addFastPattern).toBeDefined();
      await addFastPattern!.trigger("click");
      await nextTick();
      const fastElement = fastCard as HTMLElement;
      const fastButtons = Array.from(fastElement.querySelectorAll<HTMLButtonElement>("button"));
      for (const button of fastButtons) {
        if ((button.getAttribute("title") || "").includes("removeRule") || button.className.includes("shrink-0")) {
          button.click();
          await nextTick();
        }
      }
      const fastSelects = fastCardWrapper!.findAll("select");
      for (const select of fastSelects) {
        const options = Array.from((select.element as HTMLSelectElement).options).filter(option => !option.disabled);
        if (options.length > 1) await select.setValue(options[options.length - 1].value);
      }
      await nextTick();
      const fallbackInputs = fastCardWrapper!.findAll('input[type="text"]');
      for (const input of fallbackInputs) await input.setValue("fallback message");
      await wrapper.findAll("button").find(btn => btn.text().includes("admin.settings.openaiFastPolicy.addRule"))!.trigger("click");
      await nextTick();

      const turnstile = wrapper.find('[data-testid="captcha-provider-turnstile"]');
      if (turnstile.exists()) await turnstile.trigger("click");
      const tencent = wrapper.find('[data-testid="captcha-provider-tencent"]');
      if (tencent.exists()) await tencent.trigger("click");
      const tencentCn = wrapper.find('[data-testid="tencent-captcha-region-cn"]');
      if (tencentCn.exists()) await tencentCn.trigger("click");
      const tencentIntl = wrapper.find('[data-testid="tencent-captcha-region-intl"]');
      if (tencentIntl.exists()) await tencentIntl.trigger("click");
      const aliyun = wrapper.find('[data-testid="captcha-provider-aliyun"]');
      if (aliyun.exists()) await aliyun.trigger("click");
      await nextTick();
      const aliyunCn = wrapper.findAll("button").find(btn => btn.text().includes("admin.settings.aliyunCaptcha.regionCn"));
      if (aliyunCn) await aliyunCn.trigger("click");
      const aliyunSgp = wrapper.findAll("button").find(btn => btn.text().includes("admin.settings.aliyunCaptcha.regionSgp"));
      if (aliyunSgp) await aliyunSgp.trigger("click");

      const modalMode = wrapper.findAll("button").find(btn => btn.text().includes("弹窗") || btn.text().includes("Modal"));
      if (modalMode) await modalMode.trigger("click");
      const checkboxMode = wrapper.findAll("button").find(btn => btn.text().includes("复选框") || btn.text().includes("Checkbox"));
      if (checkboxMode) await checkboxMode.trigger("click");
      await nextTick();

      const blacklistRemove = wrapper.findAll("button").filter(btn => btn.text() === "" && btn.classes().includes("p-1"));
      for (const button of blacklistRemove.slice(0, 3)) {
        if (button.attributes("disabled") === undefined) await button.trigger("click");
      }
      await nextTick();
    } finally {
      wrapper.unmount();
    }
  }, 30000);
});

describe("admin SettingsView save validation boundaries", () => {
  beforeEach(() => {
    getSettings.mockReset().mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockReset().mockResolvedValue({});
    getWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    updateWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    getAdminApiKey.mockReset().mockResolvedValue({ exists: false, masked_key: "" });
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getGroups.mockReset().mockResolvedValue([]);
    getProviders.mockReset().mockResolvedValue({ data: [] });
    listProxies.mockReset().mockResolvedValue({ items: [] });
    getOverloadCooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_minutes: 10 });
    updateOverloadCooldownSettings.mockReset().mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_seconds: 5 });
    updateRateLimit429CooldownSettings.mockReset().mockImplementation(async payload => payload);
    getStreamTimeoutSettings.mockReset().mockResolvedValue({ enabled: true, action: "temp_unsched", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
    updateStreamTimeoutSettings.mockReset().mockImplementation(async payload => payload);
    getRectifierSettings.mockReset().mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: [] });
    updateRectifierSettings.mockReset().mockImplementation(async payload => payload);
    getBetaPolicySettings.mockReset().mockResolvedValue({ rules: [] });
    updateBetaPolicySettings.mockReset().mockImplementation(async payload => payload);
    showError.mockReset();
    showSuccess.mockReset();
  });

  it("rejects invalid settings combinations and normalizes optional values on a valid save", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      const submit = async () => {
        await wrapper.get("form").trigger("submit.prevent");
        await flushPromises();
      };
      const expectRejected = async (mutate: () => void, message?: string) => {
        updateSettings.mockClear();
        showError.mockClear();
        mutate();
        await submit();
        expect(updateSettings).not.toHaveBeenCalled();
        expect(showError).toHaveBeenCalled();
        if (message) expect(showError).toHaveBeenLastCalledWith(message);
      };

      await expectRejected(() => {
        vm.form.affiliate_order_required = true;
        vm.form.affiliate_cny_per_usd = "bad";
      }, "admin.settings.features.affiliate.fxInvalid");
      vm.form.affiliate_order_required = false;
      vm.form.affiliate_cny_per_usd = "";

      await expectRejected(() => {
        vm.form.gateway_ingress_timeouts = [{ domain: "", timeout_seconds: 1 }];
      }, "admin.settings.gatewayIngressTimeouts.invalid");
      vm.form.gateway_ingress_timeouts = [];

      await expectRejected(() => {
        vm.form.channel_monitor_enabled = true;
        vm.form.channel_monitor_mode = "v1";
        vm.form.channel_monitor_probe_response_header_timeout_seconds = 20;
        vm.form.channel_monitor_probe_total_timeout_seconds = 10;
      }, expect.stringContaining("admin.settings.features.channelMonitor.probeTimeoutsError"));
      vm.form.channel_monitor_probe_response_header_timeout_seconds = 5;
      vm.form.channel_monitor_probe_total_timeout_seconds = 10;

      await expectRejected(() => {
        vm.form.table_default_page_size = 0;
      }, expect.stringContaining("admin.settings.site.tableDefaultPageSizeRangeError"));
      vm.form.table_default_page_size = 20;

      await expectRejected(() => {
        vm.tablePageSizeOptionsInput = "bad";
      }, expect.stringContaining("admin.settings.site.tablePageSizeOptionsFormatError"));
      vm.tablePageSizeOptionsInput = "10,20,50,100";

      await expectRejected(() => {
        vm.form.login_agreement_enabled = true;
        vm.form.login_agreement_documents = [];
      });
      await expectRejected(() => {
        vm.form.login_agreement_documents = [{ id: "a", title: "", content_md: "" }];
      });
      await expectRejected(() => {
        vm.form.login_agreement_documents = [
          { id: "a", title: "A", content_md: "" },
          { id: "a", title: "B", content_md: "" }
        ];
      });
      vm.form.login_agreement_documents = [
        { id: "a", title: "A", content_md: "" },
        { id: "b", title: "B", content_md: "" }
      ];

      await expectRejected(() => {
        vm.form.default_subscriptions = [
          { group_id: 1, validity_days: 30 },
          { group_id: 1, validity_days: 30 }
        ];
      }, expect.stringContaining("admin.settings.defaults.defaultSubscriptionsDuplicate"));
      vm.form.default_subscriptions = [];

      await expectRejected(() => {
        vm.authSourceDefaults.email.subscriptions = [
          { group_id: 2, validity_days: 30 },
          { group_id: 2, validity_days: 30 }
        ];
      });
      vm.authSourceDefaults.email.subscriptions = [];

      await expectRejected(() => {
        vm.form.wechat_connect_mp_enabled = true;
        vm.form.wechat_connect_mobile_enabled = true;
      });
      vm.form.wechat_connect_mobile_enabled = false;

      showError.mockClear();
      vm.form.frontend_url = "ftp://bad";
      vm.form.doc_url = "not-a-url";
      vm.form.login_agreement_mode = "checkbox";
      vm.form.audit_log_retention_days = Number.NaN;
      vm.form.affiliate_rebate_rate = 0;
      vm.form.grok_default_text_model = "";
      vm.form.claude_oauth_system_prompt = "";
      vm.form.codex_residency = "us";
      vm.form.client_disconnect_consecutive_ban_threshold = 0;
      vm.form.cyber_session_block_ttl_seconds = 0;
      vm.form.payment_min_amount = 0;
      vm.form.payment_max_amount = 0;
      vm.form.payment_daily_limit = 0;
      vm.form.payment_max_pending_orders = 0;
      vm.form.payment_order_timeout_minutes = 0;
      vm.form.payment_balance_recharge_multiplier = 0;
      vm.form.payment_cancel_rate_limit_max = 0;
      vm.form.payment_cancel_rate_limit_window = 0;
      vm.form.account_quota_notify_emails = null;
      vm.form.quality_inspection_quarantine_cooldown_minutes = 0;
      vm.form.quality_inspection_max_requests_per_round = 0;
      vm.form.quality_inspection_stability_rounds = 0;
      vm.form.channel_monitor_default_interval_seconds = 0;
      await submit();
      expect(showError).not.toHaveBeenCalled();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      const payload = updateSettings.mock.calls[0][0] as Record<string, any>;
      expect(payload.frontend_url).toBe("");
      expect(payload.doc_url).toBe("");
      expect(payload.login_agreement_mode).toBe("checkbox");
      expect(payload.grok_default_text_model).toBe("grok-4.5");
      expect(payload.codex_residency).toBe("us");
      expect(payload.client_disconnect_consecutive_ban_threshold).toBe(10);
      expect(payload.cyber_session_block_ttl_seconds).toBe(3600);
      expect(payload.payment_min_amount).toBe(0);
      expect(payload.payment_balance_recharge_multiplier).toBe(1);
      expect(payload.payment_cancel_rate_limit_max).toBe(10);
      expect(payload.payment_cancel_rate_limit_window).toBe(1);
      expect(payload.quality_inspection_quarantine_cooldown_minutes).toBe(60);
      expect(payload.quality_inspection_max_requests_per_round).toBe(30);
      expect(payload.quality_inspection_stability_rounds).toBe(5);
      expect(payload.channel_monitor_default_interval_seconds).toBe(60);
      expect(payload.affiliate_rebate_rate).toBe(0);
    } finally {
      wrapper.unmount();
    }
  });
});

describe("admin SettingsView save validation boundaries", () => {
  beforeEach(() => {
    getSettings.mockReset().mockResolvedValue({ ...baseSettingsResponse });
    updateSettings.mockReset().mockResolvedValue({});
    getWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    updateWebSearchEmulationConfig.mockReset().mockResolvedValue({ enabled: false, providers: [] });
    getAdminApiKey.mockReset().mockResolvedValue({ exists: false, masked_key: "" });
    regenerateAdminApiKey.mockReset();
    deleteAdminApiKey.mockReset();
    testSmtpConnection.mockReset();
    sendTestEmail.mockReset();
    getGroups.mockReset().mockResolvedValue([]);
    getProviders.mockReset().mockResolvedValue({ data: [] });
    listProxies.mockReset().mockResolvedValue({ items: [] });
    getOverloadCooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_minutes: 10 });
    updateOverloadCooldownSettings.mockReset().mockImplementation(async payload => payload);
    getRateLimit429CooldownSettings.mockReset().mockResolvedValue({ enabled: true, cooldown_seconds: 5 });
    updateRateLimit429CooldownSettings.mockReset().mockImplementation(async payload => payload);
    getStreamTimeoutSettings.mockReset().mockResolvedValue({ enabled: true, action: "temp_unsched", temp_unsched_minutes: 5, threshold_count: 3, threshold_window_minutes: 10 });
    updateStreamTimeoutSettings.mockReset().mockImplementation(async payload => payload);
    getRectifierSettings.mockReset().mockResolvedValue({ enabled: true, thinking_signature_enabled: true, thinking_budget_enabled: true, apikey_signature_enabled: false, apikey_signature_patterns: [] });
    updateRectifierSettings.mockReset().mockImplementation(async payload => payload);
    getBetaPolicySettings.mockReset().mockResolvedValue({ rules: [] });
    updateBetaPolicySettings.mockReset().mockImplementation(async payload => payload);
    showError.mockReset();
    showSuccess.mockReset();
  });

  it("rejects invalid settings combinations and normalizes optional values on a valid save", async () => {
    const wrapper = mountView();
    const vm = wrapper.vm as any;
    try {
      await flushPromises();
      const submit = async () => {
        await wrapper.get("form").trigger("submit.prevent");
        await flushPromises();
      };
      const expectRejected = async (mutate: () => void, message?: string) => {
        updateSettings.mockClear();
        showError.mockClear();
        mutate();
        await submit();
        expect(updateSettings).not.toHaveBeenCalled();
        expect(showError).toHaveBeenCalled();
        if (message) expect(showError).toHaveBeenLastCalledWith(message);
      };

      await expectRejected(() => {
        vm.form.affiliate_order_required = true;
        vm.form.affiliate_cny_per_usd = "bad";
      }, "admin.settings.features.affiliate.fxInvalid");
      vm.form.affiliate_order_required = false;
      vm.form.affiliate_cny_per_usd = "";

      await expectRejected(() => {
        vm.form.gateway_ingress_timeouts = [{ domain: "", timeout_seconds: 1 }];
      }, "admin.settings.gatewayIngressTimeouts.invalid");
      vm.form.gateway_ingress_timeouts = [];

      await expectRejected(() => {
        vm.form.channel_monitor_enabled = true;
        vm.form.channel_monitor_mode = "v1";
        vm.form.channel_monitor_probe_response_header_timeout_seconds = 20;
        vm.form.channel_monitor_probe_total_timeout_seconds = 10;
      }, expect.stringContaining("admin.settings.features.channelMonitor.probeTimeoutsError"));
      vm.form.channel_monitor_probe_response_header_timeout_seconds = 5;
      vm.form.channel_monitor_probe_total_timeout_seconds = 10;

      await expectRejected(() => {
        vm.form.table_default_page_size = 0;
      }, expect.stringContaining("admin.settings.site.tableDefaultPageSizeRangeError"));
      vm.form.table_default_page_size = 20;

      await expectRejected(() => {
        vm.tablePageSizeOptionsInput = "bad";
      }, expect.stringContaining("admin.settings.site.tablePageSizeOptionsFormatError"));
      vm.tablePageSizeOptionsInput = "10,20,50,100";

      await expectRejected(() => {
        vm.form.login_agreement_enabled = true;
        vm.form.login_agreement_documents = [];
      });
      await expectRejected(() => {
        vm.form.login_agreement_documents = [{ id: "a", title: "", content_md: "" }];
      });
      await expectRejected(() => {
        vm.form.login_agreement_documents = [
          { id: "a", title: "A", content_md: "" },
          { id: "a", title: "B", content_md: "" }
        ];
      });
      vm.form.login_agreement_documents = [
        { id: "a", title: "A", content_md: "" },
        { id: "b", title: "B", content_md: "" }
      ];

      await expectRejected(() => {
        vm.form.default_subscriptions = [
          { group_id: 1, validity_days: 30 },
          { group_id: 1, validity_days: 30 }
        ];
      }, expect.stringContaining("admin.settings.defaults.defaultSubscriptionsDuplicate"));
      vm.form.default_subscriptions = [];

      await expectRejected(() => {
        vm.authSourceDefaults.email.subscriptions = [
          { group_id: 2, validity_days: 30 },
          { group_id: 2, validity_days: 30 }
        ];
      });
      vm.authSourceDefaults.email.subscriptions = [];

      await expectRejected(() => {
        vm.form.wechat_connect_mp_enabled = true;
        vm.form.wechat_connect_mobile_enabled = true;
      });
      vm.form.wechat_connect_mobile_enabled = false;

      showError.mockClear();
      vm.form.frontend_url = "ftp://bad";
      vm.form.doc_url = "not-a-url";
      vm.form.login_agreement_mode = "checkbox";
      vm.form.audit_log_retention_days = Number.NaN;
      vm.form.affiliate_rebate_rate = 0;
      vm.form.grok_default_text_model = "";
      vm.form.claude_oauth_system_prompt = "";
      vm.form.codex_residency = "us";
      vm.form.client_disconnect_consecutive_ban_threshold = 0;
      vm.form.cyber_session_block_ttl_seconds = 0;
      vm.form.payment_min_amount = 0;
      vm.form.payment_max_amount = 0;
      vm.form.payment_daily_limit = 0;
      vm.form.payment_max_pending_orders = 0;
      vm.form.payment_order_timeout_minutes = 0;
      vm.form.payment_balance_recharge_multiplier = 0;
      vm.form.payment_cancel_rate_limit_max = 0;
      vm.form.payment_cancel_rate_limit_window = 0;
      vm.form.account_quota_notify_emails = null;
      vm.form.quality_inspection_quarantine_cooldown_minutes = 0;
      vm.form.quality_inspection_max_requests_per_round = 0;
      vm.form.quality_inspection_stability_rounds = 0;
      vm.form.channel_monitor_default_interval_seconds = 0;
      await submit();
      expect(showError).not.toHaveBeenCalled();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      const payload = updateSettings.mock.calls[0][0] as Record<string, any>;
      expect(payload.frontend_url).toBe("");
      expect(payload.doc_url).toBe("");
      expect(payload.login_agreement_mode).toBe("checkbox");
      expect(payload.grok_default_text_model).toBe("grok-4.5");
      expect(payload.codex_residency).toBe("us");
      expect(payload.client_disconnect_consecutive_ban_threshold).toBe(10);
      expect(payload.cyber_session_block_ttl_seconds).toBe(3600);
      expect(payload.payment_min_amount).toBe(0);
      expect(payload.payment_balance_recharge_multiplier).toBe(1);
      expect(payload.payment_cancel_rate_limit_max).toBe(10);
      expect(payload.payment_cancel_rate_limit_window).toBe(1);
      expect(payload.quality_inspection_quarantine_cooldown_minutes).toBe(60);
      expect(payload.quality_inspection_max_requests_per_round).toBe(30);
      expect(payload.quality_inspection_stability_rounds).toBe(5);
      expect(payload.channel_monitor_default_interval_seconds).toBe(60);
      expect(payload.affiliate_rebate_rate).toBe(0);
    } finally {
      wrapper.unmount();
    }
  });
});
