/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
import i18next from 'i18next'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { useClipboard } from '@/hooks/useClipboard'
import { useAppStore } from '@/stores/app'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { Fragment, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type ClipboardEvent as ReactClipboardEvent } from 'react'
import './settingsWorkspace.css'
import { PageHead } from '@/components/layout/PageHead'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { listPlatformIds } from "@/constants/platformCatalog";
import { adminAPI } from "@/api";
import {
  appendAuthSourceDefaultsToUpdateRequest,
  buildAuthSourceDefaultsState,
  normalizeAccountSchedulingThresholdsMap,
  normalizePlatformQuotasMap,
  sanitizeAccountSchedulingThresholdsMap,
  sanitizePlatformQuotasMap,
  SCHEDULING_THRESHOLD_PLATFORMS,
  defaultWeChatConnectScopesForMode,
  deriveWeChatConnectStoredMode,
  normalizeDefaultSubscriptionSettings,
  resolveWeChatConnectModeCapabilities,
} from "@/api/admin/settings";
import type {
  AuthSourceDefaultsState,
  AuthSourceType,
  SystemSettings,
  PricingFallbackModels,
  UpdateSettingsRequest,
  DefaultSubscriptionSetting,
  DefaultPlatformQuotasMap,
  OpenAIFastPolicyRule,
  WeChatConnectMode,
  WebSearchEmulationConfig,
  WebSearchProviderConfig,
  WebSearchTestResult,
} from "@/api/admin/settings";
import type {
  AdminGroup,
  LoginAgreementDocument,
  NotifyEmailEntry,
  Proxy,
} from "@/types";
import type { ProviderInstance } from "@/types/payment";
import { getTimezoneOptions } from "@/utils/timezones";
import { normalizeCatalogLayout } from "@/utils/catalogLayout";
import { getCountryOptions } from "@/utils/countries";
import {
  SITE_BILLING_MODES,
  SITE_BILLING_MODE_I18N_KEYS,
  billingModeToSettings,
  resolveSiteBillingMode,
  type SiteBillingMode,
} from "@/utils/siteBillingMode";
import {
  normalizeRechargeBonusMode,
  normalizeRechargeBonusTiers,
  sanitizeRechargeBonusTiersForSubmit,
  type RechargeBonusMode,
  type RechargeBonusTierDraft,
} from "@/utils/rechargeBonus";
import {
  useStepUp,
  isStepUpCancelled,
  isStepUpBlocked,
  stepUpBlockReason,
} from '@/lib/stepUp';
import { affiliatesAPI, type AffiliateAdminEntry, type SimpleUser as AffiliateSimpleUser } from "@/api/admin/affiliates";
import { extractApiErrorMessage, extractI18nErrorMessage } from "@/utils/apiError";
import {
  parseFingerprintSignalsToRows,
  serializeFingerprintRowsToJSON,
  defaultFingerprintSignalRows,
  type FingerprintSignalRow,
} from "./codexFingerprintSignals";
import { formatBalanceRechargeMultiplier } from "@/utils/rechargeBonus";
import { normalizeVisibleMethod } from "@/components/payment/paymentFlow";
import {
  isRegistrationEmailSuffixDomainValid,
  normalizeRegistrationEmailSuffixDomain,
  normalizeRegistrationEmailSuffixDomains,
  parseRegistrationEmailSuffixWhitelistInput,
} from "@/utils/registrationEmailPolicy";
import { Icon } from '@/components/common/Icon'
import AdminAccessKeysSettings from '@/components/admin/settings/AdminAccessKeysSettings'
import PlatformPricingFallbackSettings from '@/features/admin-advanced/settings/PlatformPricingFallbackSettings'
import { Toggle } from '@/components/common/Toggle'
import { Select, type SelectOption } from '@/components/common/Select'
import OpenAIFastPolicyUserSelector from '@/features/admin-advanced/settings/OpenAIFastPolicyUserSelector'
import RegistrationEmailBlacklistEditor from '@/components/admin/settings/RegistrationEmailBlacklistEditor'
import { Link as RouterLink } from 'react-router-dom'
import { GroupBadge } from '@/components/common/GroupBadge'
import GroupOptionItem from '@/components/common/GroupOptionItem'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import ProxySelector from '@/components/common/ProxySelector'
import AppearanceSettingsCard from '@/components/admin/settings/AppearanceSettingsCard'
import ImageUpload from '@/components/common/ImageUpload'
import { Pagination } from '@/components/common/Pagination'
import RechargeBonusTierEditor from '@/components/admin/settings/RechargeBonusTierEditor'
import PaymentProviderList from '@/components/payment/PaymentProviderList'
import EmailTemplateEditor from '@/features/admin-advanced/settings/EmailTemplateEditor'
import OutboundIdentitySettings from '@/features/admin-advanced/settings/OutboundIdentitySettings'
import CodexCLIRuntimeSettings from '@/features/admin-advanced/settings/CodexCLIRuntimeSettings'
import CodexErrorMessagesPanel from '@/components/admin/settings/CodexErrorMessagesPanel'
import BackupSettings from '@/features/admin-advanced/BackupPage'
import ImageTaskSettings from '@/components/admin/ImageTaskSettings'
import PaymentProviderDialog from '@/components/payment/PaymentProviderDialog'
import { ConfirmDialog } from '@/components/common/overlay'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

type SettingsTab =
  | "general"
  | "agreement"
  | "features"
  | "security"
  | "users"
  | "gateway"
  | "identity"
  | "payment"
  | "email"
  | "imageTasks"
  | "backup";

type ClaudeOAuthSystemPromptPreset =
  | "billing"
  | "system"
  | "expansion"
  | "custom";

interface ClaudeOAuthSystemPromptBlock {
  id: string;
  enabled: boolean;
  expanded: boolean;
  type: "text";
  preset: ClaudeOAuthSystemPromptPreset;
  text: string;
  cacheControlEnabled: boolean;
  cacheControlTTL: string;
}

interface ClaudeOAuthSystemPromptRawBlock {
  enabled?: boolean;
  type?: string;
  text?: string;
  cache_control?: unknown;
}

interface DefaultSubscriptionGroupOption extends SelectOption {
  value: number;
  label: string;
  description?: string;
  platform: AdminGroup["platform"];
  subscriptionType: AdminGroup["subscription_type"];
  rate: number;
}

type SettingsForm = Omit<
  SystemSettings,
  | "wechat_connect_open_enabled"
  | "wechat_connect_mp_enabled"
  | "wechat_connect_mobile_enabled"
> & {
  /** Form always binds a concrete boolean (SystemSettings marks this optional). */
  channel_monitor_hide_throughput: boolean;
  channel_monitor_show_quota: boolean;
  channel_monitor_v1_enabled: boolean;
  channel_monitor_hide_user_ranking: boolean;
  smtp_password: string;
  turnstile_secret_key: string;
  tencent_captcha_app_secret_key: string;
  tencent_captcha_cloud_secret_id: string;
  tencent_captcha_cloud_secret_key: string;
  aliyun_captcha_access_key_secret: string;
  linuxdo_connect_client_secret: string;
  dingtalk_connect_client_secret: string;
  wechat_connect_app_secret: string;
  wechat_connect_open_app_secret: string;
  wechat_connect_mp_app_secret: string;
  wechat_connect_mobile_app_secret: string;
  wechat_connect_open_enabled: boolean;
  wechat_connect_mp_enabled: boolean;
  wechat_connect_mobile_enabled: boolean;
  oidc_connect_client_secret: string;
  github_oauth_client_secret: string;
  google_oauth_client_secret: string;
  force_email_on_third_party_signup: boolean;
  openai_low_upstream_rate_priority_enabled: boolean;
  openai_oauth_scheduling_rate_multiplier: number;
  openai_advanced_scheduler_enabled: boolean;
  openai_advanced_scheduler_sticky_weighted_enabled: boolean;
  openai_advanced_scheduler_subscription_priority_enabled: boolean;
  openai_advanced_scheduler_lb_top_k: string;
  openai_advanced_scheduler_weight_priority: string;
  openai_advanced_scheduler_weight_load: string;
  openai_advanced_scheduler_weight_queue: string;
  openai_advanced_scheduler_weight_error_rate: string;
  openai_advanced_scheduler_weight_ttft: string;
  openai_advanced_scheduler_weight_reset: string;
  openai_advanced_scheduler_weight_quota_headroom: string;
  openai_advanced_scheduler_weight_upstream_cost: string;
  openai_advanced_scheduler_weight_previous_response: string;
  openai_advanced_scheduler_weight_session_sticky: string;
  // 充值赠送阶梯编辑态：允许留空的行，提交时清洗为 RechargeBonusTier[]
  payment_recharge_bonus_tiers: RechargeBonusTierDraft[];
  payment_recharge_bonus_mode: RechargeBonusMode;
  payment_recharge_bonus_notice: string;
  // 系统全局平台限额 map；form 内始终归一化为全部平台对象（模板非空绑定依赖此不变量）
  default_platform_quotas: DefaultPlatformQuotasMap;
  account_scheduling_thresholds: ReturnType<typeof normalizeAccountSchedulingThresholdsMap>;
};

type CaptchaProviderSelection = "turnstile" | "tencent" | "aliyun";

type OpenAIAdvancedSchedulerOverrideKey =
  | "openai_advanced_scheduler_lb_top_k"
  | "openai_advanced_scheduler_weight_priority"
  | "openai_advanced_scheduler_weight_load"
  | "openai_advanced_scheduler_weight_queue"
  | "openai_advanced_scheduler_weight_error_rate"
  | "openai_advanced_scheduler_weight_ttft"
  | "openai_advanced_scheduler_weight_reset"
  | "openai_advanced_scheduler_weight_quota_headroom"
  | "openai_advanced_scheduler_weight_upstream_cost"
  | "openai_advanced_scheduler_weight_previous_response"
  | "openai_advanced_scheduler_weight_session_sticky";

type OpenAIAdvancedSchedulerEffectiveKey =
  | "openai_advanced_scheduler_effective_lb_top_k"
  | "openai_advanced_scheduler_effective_weight_priority"
  | "openai_advanced_scheduler_effective_weight_load"
  | "openai_advanced_scheduler_effective_weight_queue"
  | "openai_advanced_scheduler_effective_weight_error_rate"
  | "openai_advanced_scheduler_effective_weight_ttft"
  | "openai_advanced_scheduler_effective_weight_reset"
  | "openai_advanced_scheduler_effective_weight_quota_headroom"
  | "openai_advanced_scheduler_effective_weight_upstream_cost"
  | "openai_advanced_scheduler_effective_weight_previous_response"
  | "openai_advanced_scheduler_effective_weight_session_sticky";

type ForwardedClientIpHeaderResult = "added" | "duplicate" | "invalid" | "full";

type EmailOAuthProvider = "github" | "google";

interface CodexClientRow {
  originator: string;
  uaContains: string; // 逗号分隔，序列化时拆成 ua_contains 数组
  skipEngineFingerprint?: boolean;
}

type ProviderEnablementCandidate = Pick<
  ProviderInstance,
  "id" | "provider_key" | "supported_types" | "enabled" | "name"
>;

interface AffiliateState {
  loading: boolean;
  entries: AffiliateAdminEntry[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  selected: number[];
  searchTimer: number | null;
}

interface AffiliateModalState {
  open: boolean;
  mode: "add" | "edit";
  saving: boolean;
  userQuery: string;
  userResults: AffiliateSimpleUser[];
  selectedUser: AffiliateSimpleUser | null;
  editingEntry: AffiliateAdminEntry | null;
  code: string;
  rate: string | number;
  searchTimer: number | null;
}

export function useSettingsPageController(props: any) {
  const { t } = useTranslation()
  const locale = i18next.resolvedLanguage || i18next.language || 'zh'
  const propsRef = useRef(props)
  propsRef.current = props
  const isZhLocale = (() => locale.startsWith('zh'))()
  const claudeOAuthSystemPromptBlockIDRef = useRef(0)
  const tablePageSizeMin = 5
  const tablePageSizeMax = 1000
  const tablePageSizeDefault = 20
  const savedGatewayIngressTimeoutsRef = useRef("[]")
  const defaultClaudeCodeSystemPrompt =
    "You are Claude Code, Anthropic's official CLI for Claude.";
  const defaultClaudeCodeExpansionPrompt = `You are an interactive agent that helps users with software engineering tasks. Use the instructions below and the tools available to you to assist the user.

  IMPORTANT: Assist with authorized security testing, defensive security, CTF challenges, and educational contexts. Refuse requests for destructive techniques, DoS attacks, mass targeting, supply chain compromise, or detection evasion for malicious purposes. Dual-use security tools (C2 frameworks, credential testing, exploit development) require clear authorization context: pentesting engagements, CTF competitions, security research, or defensive use cases.
  IMPORTANT: You must NEVER generate or guess URLs for the user unless you are confident that the URLs are for helping the user with programming. You may use URLs provided by the user in their messages or local files.

  # Tone and style
   - Only use emojis if the user explicitly requests it. Avoid using emojis in all communication unless asked.
   - Your responses should be short and concise.
   - When referencing specific functions or pieces of code include the pattern file_path:line_number to allow the user to easily navigate to the source code location.
   - When referencing GitHub issues or pull requests, use the owner/repo#123 format (e.g. anthropics/claude-code#100) so they render as clickable links.
   - Do not use a colon before tool calls. Your tool calls may not be shown directly in the output, so text like "Let me read the file:" followed by a read tool call should just be "Let me read the file." with a period.`;
  const defaultClaudeOAuthSystemPromptBlocks =
    serializeClaudeOAuthSystemPromptBlocksToJSON(
      createDefaultClaudeOAuthSystemPromptBlocks(),
    );
  function createInitialState() {
    return {
      activeTab: ("general") as SettingsTab,
      pricingFallbackLoaded: false,
      identityTabVisited: false,
      loading: true,
      loadFailed: false,
      saving: false,
      testingSmtp: false,
      sendingTestEmail: false,
      smtpPasswordManuallyEdited: false,
      testEmailAddress: "",
      registrationEmailSuffixWhitelistTags: ([]) as string[],
      registrationEmailSuffixWhitelistDraft: "",
      forwardedClientIpHeaderDraft: "",
      tablePageSizeOptionsInput: "10, 20, 50, 100",
      frontendUrlAllowlistInput: "",
      adminApiKeyLoading: true,
      adminApiKeyExists: false,
      adminApiKeyMasked: "",
      adminApiKeyOperating: false,
      newAdminApiKey: "",
      subscriptionGroups: ([]) as AdminGroup[],
      ollamaCloudUsageLoading: true,
      ollamaCloudUsageSaving: false,
      ollamaCloudUsageForm: {
      enabled: false,
      interval_minutes: 60,
      debounce_minutes: 1,
    },
      overloadCooldownLoading: true,
      overloadCooldownSaving: false,
      overloadCooldownForm: {
      enabled: true,
      cooldown_minutes: 10,
    },
      rateLimit429CooldownLoading: true,
      rateLimit429CooldownSaving: false,
      rateLimit429CooldownForm: {
      enabled: true,
      cooldown_seconds: 5,
    },
      panelRateLimitLoading: true,
      panelRateLimitSaving: false,
      panelRateLimitForm: {
      enabled: true,
      user_rpm: 240,
      heavy_rpm: 60,
      exempt_admin: true,
      public_ip_rpm: 300,
    },
      streamTimeoutLoading: true,
      streamTimeoutSaving: false,
      streamTimeoutForm: {
      enabled: true,
      action: "temp_unsched" as "temp_unsched" | "error" | "none",
      temp_unsched_minutes: 5,
      threshold_count: 3,
      threshold_window_minutes: 10,
    },
      rectifierLoading: true,
      rectifierSaving: false,
      rectifierForm: {
      enabled: true,
      thinking_signature_enabled: true,
      thinking_budget_enabled: true,
      apikey_signature_enabled: false,
      apikey_signature_patterns: [] as string[],
    },
      betaPolicyLoading: true,
      betaPolicySaving: false,
      betaPolicyForm: {
      rules: [] as Array<{
        beta_token: string;
        action: "pass" | "filter" | "block";
        scope: "all" | "oauth" | "apikey" | "bedrock";
        error_message?: string;
        model_whitelist?: string[];
        fallback_action?: "pass" | "filter" | "block";
        fallback_error_message?: string;
      }>,
    },
      openaiFastPolicyForm: {
      rules: [] as OpenAIFastPolicyRule[],
    },
      openaiFastPolicyLoaded: false,
      claudeOAuthSystemPromptBlocks: (createDefaultClaudeOAuthSystemPromptBlocks()) as ClaudeOAuthSystemPromptBlock[],
      form: ({
      registration_enabled: true,
      email_verify_enabled: false,
      registration_email_suffix_whitelist: [],
      registration_email_domain_quota_enabled: false,
      promo_code_enabled: false,
      invitation_code_enabled: false,
      password_reset_enabled: false,
      totp_enabled: false,
      totp_encryption_key_configured: false,
      passkey_enabled: false,
      passkey_configured: false,
      passkey_rp_id: "",
      passkey_rp_origins: [],
      session_binding_enabled: false,
      step_up_enabled: false,
      audit_log_retention_days: 180,
      login_agreement_enabled: false,
      login_agreement_mode: "modal",
      login_agreement_updated_at: "2026-03-31",
      login_agreement_documents: defaultLoginAgreementDocuments(),
      default_balance: 0,
      default_platform_quotas: normalizePlatformQuotasMap() as DefaultPlatformQuotasMap,
      account_scheduling_thresholds: normalizeAccountSchedulingThresholdsMap(),
      affiliate_rebate_rate: 20,
      affiliate_rebate_freeze_hours: 0,
      affiliate_rebate_duration_days: 0,
      affiliate_rebate_per_invitee_cap: 0,
      affiliate_admin_recharge_enabled: false,
      affiliate_order_required: false,
      affiliate_cny_per_usd: '',
      default_concurrency: 1,
      default_subscriptions: [],
      force_email_on_third_party_signup: false,
      default_user_rpm_limit: 0,
      async_image_user_images_per_minute: 0,
      site_name: "Sub2API Plus",
      site_logo: "",
      site_subtitle: "Subscription to API Conversion Platform",
      api_base_url: "",
      contact_info: "",
      doc_url: "",
      home_content: "",
      compact_home_enabled: false,
      backend_mode_enabled: false,
      hide_ccs_import_button: false,
      payment_enabled: false,
      risk_control_enabled: false,
      gateway_ingress_timeouts: [],
      client_disconnect_consecutive_ban_enabled: false,
      client_disconnect_consecutive_ban_threshold: 10,
      global_ip_access_control_enabled: false,
      cyber_policy_user_allowlist: "",
      cyber_session_block_enabled: false,
      cyber_session_block_ttl_seconds: 3600,
      payment_min_amount: 1,
      payment_max_amount: 10000,
      payment_daily_limit: 50000,
      payment_max_pending_orders: 3,
      payment_order_timeout_minutes: 30,
      payment_balance_disabled: false,
      payment_balance_recharge_multiplier: 1,
      payment_subscription_usd_to_cny_rate: 0,
      payment_recharge_fee_rate: 0,
      payment_recharge_bonus_tiers: [],
      payment_recharge_bonus_mode: "bonus",
      payment_recharge_bonus_notice: "",
      payment_enabled_types: [],
      payment_help_image_url: "",
      payment_help_text: "",
      payment_redeem_purchase_enabled: false,
      payment_redeem_purchase_url: "",
      payment_redeem_purchase_mode: "new_tab" as "new_tab" | "iframe",
      payment_product_name_prefix: "",
      payment_product_name_suffix: "",
      payment_load_balance_strategy: "round-robin",
      payment_cancel_rate_limit_enabled: false,
      payment_cancel_rate_limit_max: 10,
      payment_cancel_rate_limit_window: 1,
      payment_cancel_rate_limit_unit: "day",
      payment_cancel_rate_limit_window_mode: "rolling",
      payment_alipay_force_qrcode: false,
      payment_alipay_mobile_precreate_deep_link: false,
      table_default_page_size: tablePageSizeDefault,
      table_page_size_options: [10, 20, 50, 100],
      custom_menu_items: [] as Array<{
        id: string;
        label: string;
        icon_svg: string;
        url: string;
        visibility: "user" | "admin";
        sort_order: number;
        hide_open_button?: boolean;
      }>,
      custom_endpoints: [] as Array<{
        name: string;
        endpoint: string;
        description: string;
      }>,
      frontend_url: "",
      frontend_url_allowlist: [],
      smtp_host: "",
      smtp_port: 587,
      smtp_username: "",
      smtp_password: "",
      smtp_password_configured: false,
      smtp_from_email: "",
      smtp_from_name: "",
      smtp_use_tls: true,
      // Cloudflare Turnstile
      turnstile_enabled: false,
      turnstile_site_key: "",
      turnstile_secret_key: "",
      turnstile_secret_key_configured: false,
      tencent_captcha_enabled: false,
      tencent_captcha_app_id: "",
      tencent_captcha_app_secret_key: "",
      tencent_captcha_app_secret_key_configured: false,
      tencent_captcha_cloud_secret_id: "",
      tencent_captcha_cloud_secret_id_configured: false,
      tencent_captcha_cloud_secret_key: "",
      tencent_captcha_cloud_secret_key_configured: false,
      tencent_captcha_region: "cn",
      aliyun_captcha_enabled: false,
      aliyun_captcha_access_key_id: "",
      aliyun_captcha_access_key_secret: "",
      aliyun_captcha_access_key_secret_configured: false,
      aliyun_captcha_scene_id: "",
      aliyun_captcha_prefix: "",
      aliyun_captcha_region: "cn",
      api_key_acl_trust_forwarded_ip: true,
      forwarded_client_ip_headers: [],
      // LinuxDo Connect OAuth 登录
      linuxdo_connect_enabled: false,
      linuxdo_connect_client_id: "",
      linuxdo_connect_client_secret: "",
      linuxdo_connect_client_secret_configured: false,
      linuxdo_connect_redirect_url: "",
      // DingTalk Connect OAuth 登录
      dingtalk_connect_enabled: false,
      dingtalk_connect_client_id: "",
      dingtalk_connect_client_secret: "",
      dingtalk_connect_client_secret_configured: false,
      dingtalk_connect_redirect_url: "",
      dingtalk_connect_corp_restriction_policy: "none",
      dingtalk_connect_internal_corp_id: "",
      dingtalk_connect_bypass_registration: false,
      dingtalk_connect_sync_corp_email: false,
      dingtalk_connect_sync_display_name: false,
      dingtalk_connect_sync_dept: false,
      dingtalk_connect_sync_corp_email_attr_key: "dingtalk_email",
      dingtalk_connect_sync_display_name_attr_key: "dingtalk_name",
      dingtalk_connect_sync_dept_attr_key: "dingtalk_department",
      dingtalk_connect_sync_corp_email_attr_name: localText("钉钉企业邮箱", "DingTalk Corporate Email"),
      dingtalk_connect_sync_display_name_attr_name: localText("钉钉姓名", "DingTalk Name"),
      dingtalk_connect_sync_dept_attr_name: localText("钉钉部门", "DingTalk Department"),
      wechat_connect_enabled: false,
      wechat_connect_app_id: "",
      wechat_connect_app_secret: "",
      wechat_connect_app_secret_configured: false,
      wechat_connect_open_app_id: "",
      wechat_connect_open_app_secret: "",
      wechat_connect_open_app_secret_configured: false,
      wechat_connect_mp_app_id: "",
      wechat_connect_mp_app_secret: "",
      wechat_connect_mp_app_secret_configured: false,
      wechat_connect_mobile_app_id: "",
      wechat_connect_mobile_app_secret: "",
      wechat_connect_mobile_app_secret_configured: false,
      wechat_connect_open_enabled: false,
      wechat_connect_mp_enabled: false,
      wechat_connect_mobile_enabled: false,
      wechat_connect_mode: "open",
      wechat_connect_scopes: "snsapi_login",
      wechat_connect_redirect_url: "",
      wechat_connect_frontend_redirect_url: "/auth/wechat/callback",
      // Generic OIDC OAuth 登录
      oidc_connect_enabled: false,
      oidc_connect_provider_name: "OIDC",
      oidc_connect_client_id: "",
      oidc_connect_client_secret: "",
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
      oidc_connect_use_pkce: false,
      oidc_connect_validate_id_token: false,
      oidc_connect_allowed_signing_algs: "RS256,ES256,PS256",
      oidc_connect_clock_skew_seconds: 120,
      oidc_connect_require_email_verified: false,
      oidc_connect_userinfo_email_path: "",
      oidc_connect_userinfo_id_path: "",
      oidc_connect_userinfo_username_path: "",
      // GitHub / Google 邮箱快捷登录
      github_oauth_enabled: false,
      github_oauth_client_id: "",
      github_oauth_client_secret: "",
      github_oauth_client_secret_configured: false,
      github_oauth_redirect_url: "",
      github_oauth_frontend_redirect_url: "/auth/oauth/callback",
      google_oauth_enabled: false,
      google_oauth_client_id: "",
      google_oauth_client_secret: "",
      google_oauth_client_secret_configured: false,
      google_oauth_redirect_url: "",
      google_oauth_frontend_redirect_url: "/auth/oauth/callback",
      // Model fallback
      pricing_fallback_models: {} as PricingFallbackModels,
      enable_model_fallback: false,
      fallback_model_anthropic: "claude-3-5-sonnet-20241022",
      fallback_model_openai: "gpt-4o",
      fallback_model_gemini: "gemini-2.5-pro",
      fallback_model_antigravity: "gemini-2.5-pro",
      grok_default_text_model: "grok-4.5",
      grok_cross_client_model_map_enabled: false,
      grok_default_base_url_mode: "cli",
      // Identity patch (Claude -> Gemini)
      enable_identity_patch: true,
      identity_patch_prompt: "",
      // Ops monitoring (vNext)
      ops_monitoring_enabled: true,
      ops_realtime_monitoring_enabled: true,
      ops_query_mode_default: "auto",
      ops_metrics_interval_seconds: 60,
      // Claude Code version check
      min_claude_code_version: "",
      max_claude_code_version: "",
      // 分组隔离
      allow_ungrouped_key_scheduling: false,
      openai_low_upstream_rate_priority_enabled: false,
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
      // Gateway forwarding behavior
      enable_fingerprint_unification: true,
      enable_metadata_passthrough: false,
      enable_cch_signing: false,
      enable_claude_oauth_system_prompt_injection: true,
      claude_oauth_system_prompt: "",
      claude_oauth_system_prompt_blocks: defaultClaudeOAuthSystemPromptBlocks,
      enable_anthropic_cache_ttl_1h_injection: false,
      rewrite_message_cache_control: false,
      enable_client_dateline_normalization: true,
      antigravity_user_agent_version: "",
      openai_codex_user_agent: "",
      openai_codex_environment_timezone: "",
      openai_codex_egress_country: "",
      openai_codex_ws_enabled: true,
      openai_codex_http_ws_enabled: false,
      openai_codex_safety_buffering_suppressed: false,
      openai_error_messages_normalized: false,
      openai_codex_ws_deployment_allowed: true,
      codex_residency: "off",
      codex_legacy_client_profile_compatibility_enabled: false,
      openai_codex_local_group_quota_enabled: false,
      openai_codex_client_version: "",
      openai_codex_client_version_effective: "",
      openai_codex_client_version_source: "",
      // codex_cli_only profile policy
      min_codex_version: "",
      max_codex_version: "",
      codex_cli_only_allow_app_server_clients: false,
      codex_cli_only_engine_fingerprint_signals: "",
      codex_cli_only_blacklist: "",
      codex_cli_only_whitelist: "",
      // 余额、订阅到期与账号限额通知
      balance_low_notify_enabled: false,
      balance_low_notify_threshold: 0,
      balance_low_notify_recharge_url: "",
      subscription_expiry_notify_enabled: true,
      account_quota_notify_enabled: false,
      account_quota_notify_emails: [] as NotifyEmailEntry[],
      // Model Quality Inspection feature switches
      model_quality_inspection_enabled: false,
      quality_inspection_quarantine_enabled: false,
      quality_inspection_quarantine_cooldown_minutes: 60,
      quality_inspection_max_requests_per_round: 30,
      quality_inspection_stability_rounds: 5,
      // Channel Monitor feature switch
      channel_monitor_enabled: true,
      channel_monitor_mode: 'v1' as 'v1' | 'v2' | 'v3',
      channel_monitor_default_interval_seconds: 60,
      channel_monitor_probe_response_header_timeout_seconds: 30,
      channel_monitor_probe_total_timeout_seconds: 45,
      channel_monitor_hide_throughput: false,
      channel_monitor_show_quota: false,
      channel_monitor_v1_enabled: false,
      channel_monitor_hide_user_ranking: false,
      // Available Channels feature switch
      available_channels_enabled: false,
      available_channels_layout: 'card',
      // Subscription feature switch (user sidebar "My Subscriptions" entry)
      subscription_enabled: true,
      // Model Plaza feature switches + description
      model_plaza_enabled: false,
      model_plaza_layout: 'card',
      model_plaza_require_auth: false,
      model_plaza_description: '',
      // Plugin management menu visibility; plugin runtime is unaffected.
      plugin_management_enabled: false,
      // Affiliate (邀请返利) feature switch
      affiliate_enabled: false,
      // Allow user view error requests
      allow_user_view_error_requests: false,
    }) as SettingsForm,
      captchaProviderSelection: ("turnstile") as CaptchaProviderSelection,
      authSourceDefaults: (buildAuthSourceDefaultsState({})) as AuthSourceDefaultsState,
      webSearchProxies: ([]) as Proxy[],
      webSearchConfig: ({
      enabled: false,
      providers: [],
    }) as WebSearchEmulationConfig,
      expandedProviders: ({}) as Record<number, boolean>,
      apiKeyVisible: ({}) as Record<number, boolean>,
      wsTestQuery: "",
      wsTestLoading: false,
      wsTestResult: (null) as WebSearchTestResult | null,
      wsTestDialogOpen: false,
      codexBlacklistRows: ([]) as CodexClientRow[],
      codexWhitelistRows: ([]) as CodexClientRow[],
      codexFingerprintRows: ([]) as FingerprintSignalRow[],
      loadedSettings: ({}) as Record<string, any>,
      providersLoading: false,
      providerSaving: false,
      providers: ([]) as ProviderInstance[],
      providersBaseline: ([]) as ProviderInstance[],
      showProviderDialog: false,
      showDeleteProviderDialog: false,
      editingProvider: (null) as ProviderInstance | null,
      deletingProviderId: (null) as number | null,
      affiliateState: ({
      loading: false,
      entries: [],
      total: 0,
      page: 1,
      pageSize: 20,
      search: "",
      selected: [],
      searchTimer: null,
    }) as AffiliateState,
      affiliateModal: ({
      open: false,
      mode: "add",
      saving: false,
      userQuery: "",
      userResults: [],
      selectedUser: null,
      editingEntry: null,
      code: "",
      rate: "",
      searchTimer: null,
    }) as AffiliateModalState,
      affiliateBatchModal: ({
      open: false,
      saving: false,
      rate: "",
    }) as {
      open: boolean;
      saving: boolean;
      rate: string | number;
    },
      affiliateConfirmDialog: ({
      show: false,
      title: "",
      message: "",
      confirmText: "",
      pending: null,
    }) as {
      show: boolean;
      title: string;
      message: string;
      confirmText: string;
      pending: (() => Promise<unknown>) | null;
    },
    }
  }
  const [state, setState] = useState(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<typeof state>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  function setStatePathValue(root: any, path: (string | number)[], value: unknown): any {
    if (path.length === 0) return value
    const [key, ...rest] = path
    const base: any = Array.isArray(root) ? [...root] : { ...(root || {}) }
    base[key as any] = rest.length ? setStatePathValue(base[key], rest, value) : value
    return base
  }
  const updatePath = (path: (string | number)[], value: unknown) => {
    const [root, ...rest] = path
    update({ [root]: setStatePathValue((stateRef.current as any)[root], rest, value) } as any)
  }
  const updatePathWith = (path: (string | number)[], updater: (current: any) => unknown) => {
    const [root, ...rest] = path
    const apply = (node: any, p: (string | number)[]): any => {
      if (p.length === 0) return updater(node)
      const [key, ...tail] = p
      const base: any = Array.isArray(node) ? [...node] : { ...(node || {}) }
      base[key as any] = apply(base[key], tail)
      return base
    }
    update({ [root]: apply((stateRef.current as any)[root], rest) } as any)
  }
  const pushPath = (path: (string | number)[], ...values: unknown[]) => updatePathWith(path, (current: any) => [...(current || []), ...values])
  const removeIndexPath = (path: (string | number)[], index: number) => updatePathWith(path, (current: any) => (current || []).filter((_: unknown, i: number) => i !== index))
  const popPath = (path: (string | number)[]) => updatePathWith(path, (current: any) => (current || []).slice(0, -1))
  const deleteKeyPath = (path: (string | number)[], key: string | number) => updatePathWith(path, (current: any) => { const next = { ...(current || {}) }; delete next[key]; return next })


    
    const appStore = useAppStore.getState();
    // 关闭 step-up 开关是敏感操作：后端返回 STEP_UP_REQUIRED 时弹 TOTP 码重试
    const settingsStepUp = useStepUp();
    const adminSettingsStore = useAdminSettingsStore.getState();
    const channelMonitorModes = ['v1', 'v2', 'v3'] as const;
    const channelMonitorProbeTimeoutMaxSeconds = 120;
    

    // Codex 全局出口时区/国家下拉选项：首项为空值（关闭/不声明）。
    
    
    

    function localText(zh: string, en: string): string {
      return isZhLocale ? zh : en;
    }

    

    

    
    const settingsBody = useRef<HTMLElement | null>(null);
    const bindSettingsBody = (el: any) => { settingsBody.current = el };
    
    
    const outboundIdentitySettings = useRef<any>(null);
    const bindOutboundIdentitySettings = (el: any) => { outboundIdentitySettings.current = el };
    
    
    const settingsTabs = [
      { key: "general" as SettingsTab, icon: "home" as const },
      { key: "agreement" as SettingsTab, icon: "document" as const },
      { key: "features" as SettingsTab, icon: "bolt" as const },
      { key: "security" as SettingsTab, icon: "shield" as const },
      { key: "users" as SettingsTab, icon: "user" as const },
      { key: "gateway" as SettingsTab, icon: "server" as const },
      { key: "identity" as SettingsTab, icon: "shield" as const },
      { key: "payment" as SettingsTab, icon: "creditCard" as const },
      { key: "email" as SettingsTab, icon: "mail" as const },
      { key: "imageTasks" as SettingsTab, icon: "sparkles" as const },
      { key: "backup" as SettingsTab, icon: "database" as const },
    ];

    const settingsTabKeyboardActions = {
      ArrowLeft: -1,
      ArrowUp: -1,
      ArrowRight: 1,
      ArrowDown: 1,
      Home: "first",
      End: "last",
    } as const;

    function selectSettingsTab(tab: SettingsTab): void {
      update({ activeTab: tab });
    }

    function focusSettingsTab(tab: SettingsTab): void {
      window.requestAnimationFrame(() => {
        document.getElementById(`settings-tab-${tab}`)?.focus();
      });
    }

    function handleSettingsTabKeydown(event: KeyboardEvent, tab: SettingsTab): void {
      const action =
        settingsTabKeyboardActions[
          event.key as keyof typeof settingsTabKeyboardActions
        ];
      if (action === undefined) {
        return;
      }

      event.preventDefault();
      const currentIndex = settingsTabs.findIndex((item) => item.key === tab);
      let nextIndex = currentIndex < 0 ? 0 : currentIndex;

      if (action === "first") {
        nextIndex = 0;
      } else if (action === "last") {
        nextIndex = settingsTabs.length - 1;
      } else {
        nextIndex =
          (nextIndex + action + settingsTabs.length) % settingsTabs.length;
      }

      const nextTab = settingsTabs[nextIndex]?.key;
      if (!nextTab) {
        return;
      }

      selectSettingsTab(nextTab);
      focusSettingsTab(nextTab);
    }

    const { copyToClipboard } = useClipboard();

    
    
    
    
    
    
    
    
    
    
    
    

    // Admin API Key 状态
    
    
    
    
    
    

    
    
    

    // Overload Cooldown (529) 状态
    
    
    

    // Rate Limit Cooldown (429) 状态
    
    
    

    // Panel API Rate Limit 状态
    
    
    

    // Stream Timeout 状态
    
    
    

    // Rectifier 状态
    
    
    

    // Beta Policy 状态
    
    
    

    // OpenAI Fast/Flex Policy 状态
    
    // 标记 openai_fast_policy_settings 是否已成功从后端加载，
    // 避免后端 GET 出错或字段缺失时，保存把默认规则覆盖成空数组。
    


    function defaultLoginAgreementDocuments(): LoginAgreementDocument[] {
      return [
        {
          id: "terms",
          title: localText("服务条款", "Terms of Service"),
          content_md: "",
        },
        {
          id: "usage-policy",
          title: localText("使用政策", "Usage Policy"),
          content_md: "",
        },
        {
          id: "supported-regions",
          title: localText("支持的国家和地区", "Supported Countries and Regions"),
          content_md: "",
        },
        {
          id: "service-specific-terms",
          title: localText("服务特定条款", "Service-Specific Terms"),
          content_md: "",
        },
      ];
    }

    function normalizeLoginAgreementDocumentId(raw: string): string {
      return raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/[-_]{2,}/g, "-")
        .replace(/^[-_]+|[-_]+$/g, "");
    }

    function loginAgreementRoutePath(
      doc: LoginAgreementDocument,
      index: number,
    ): string {
      const id =
        normalizeLoginAgreementDocumentId(doc.id || doc.title) || `doc-${index + 1}`;
      return `/legal/${id}`;
    }






    function nextClaudeOAuthSystemPromptBlockID(): string {
      claudeOAuthSystemPromptBlockIDRef.current += 1;
      return `claude-oauth-system-prompt-block-${claudeOAuthSystemPromptBlockIDRef.current}`;
    }

    function normalizeClaudeOAuthSystemPromptCacheTTL(value: unknown): string {
      return typeof value === "string" && value.trim() ? value.trim() : "5m";
    }

    function detectClaudeOAuthSystemPromptPreset(
      text: string,
    ): ClaudeOAuthSystemPromptPreset {
      const trimmed = text.trim();
      if (trimmed === "{billing_header}") {
        return "billing";
      }
      if (
        trimmed === "{claude_code_system_prompt}" ||
        trimmed === defaultClaudeCodeSystemPrompt
      ) {
        return "system";
      }
      if (
        trimmed === "{claude_code_expansion_prompt}" ||
        trimmed === defaultClaudeCodeExpansionPrompt
      ) {
        return "expansion";
      }
      return "custom";
    }

    function normalizeClaudeOAuthSystemPromptBlockText(
      text: string,
      expansionPrompt = "",
    ): string {
      const trimmed = text.trim();
      if (trimmed === "{claude_code_system_prompt}") {
        return defaultClaudeCodeSystemPrompt;
      }
      if (trimmed === "{claude_code_expansion_prompt}") {
        return expansionPrompt.trim() || defaultClaudeCodeExpansionPrompt;
      }
      return text;
    }

    function createClaudeOAuthSystemPromptBlock(
      overrides: Partial<ClaudeOAuthSystemPromptBlock> = {},
    ): ClaudeOAuthSystemPromptBlock {
      const text = overrides.text ?? "";
      return {
        id: nextClaudeOAuthSystemPromptBlockID(),
        enabled: overrides.enabled ?? true,
        expanded: overrides.expanded ?? true,
        type: "text",
        preset: overrides.preset ?? detectClaudeOAuthSystemPromptPreset(text),
        text,
        cacheControlEnabled: overrides.cacheControlEnabled ?? false,
        cacheControlTTL: overrides.cacheControlTTL ?? "5m",
      };
    }

    function createDefaultClaudeOAuthSystemPromptBlocks(
      expansionPrompt = "",
    ): ClaudeOAuthSystemPromptBlock[] {
      const normalizedExpansionPrompt = expansionPrompt.trim();
      const expansionText =
        normalizedExpansionPrompt || defaultClaudeCodeExpansionPrompt;

      return [
        createClaudeOAuthSystemPromptBlock({
          preset: "billing",
          text: "{billing_header}",
        }),
        createClaudeOAuthSystemPromptBlock({
          preset: "system",
          text: defaultClaudeCodeSystemPrompt,
        }),
        createClaudeOAuthSystemPromptBlock({
          preset:
            expansionText === defaultClaudeCodeExpansionPrompt
              ? "expansion"
              : "custom",
          text: expansionText,
          cacheControlEnabled: true,
          cacheControlTTL: "5m",
        }),
      ];
    }

    function parseClaudeOAuthSystemPromptCacheControl(cacheControl: unknown): {
      enabled: boolean;
      ttl: string;
    } {
      if (cacheControl === true) {
        return { enabled: true, ttl: "5m" };
      }
      if (
        cacheControl &&
        typeof cacheControl === "object" &&
        !Array.isArray(cacheControl)
      ) {
        return {
          enabled: true,
          ttl: normalizeClaudeOAuthSystemPromptCacheTTL(
            (cacheControl as Record<string, unknown>).ttl,
          ),
        };
      }
      return { enabled: false, ttl: "5m" };
    }

    function parseClaudeOAuthSystemPromptBlocks(
      raw: string,
      expansionPrompt = "",
    ): ClaudeOAuthSystemPromptBlock[] {
      const trimmed = raw.trim();
      if (!trimmed) {
        return createDefaultClaudeOAuthSystemPromptBlocks(expansionPrompt);
      }

      try {
        const parsed = JSON.parse(trimmed) as
          | ClaudeOAuthSystemPromptRawBlock[]
          | { blocks?: ClaudeOAuthSystemPromptRawBlock[] };
        const rawBlocks = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.blocks)
            ? parsed.blocks
            : [];

        if (rawBlocks.length === 0) {
          return createDefaultClaudeOAuthSystemPromptBlocks(expansionPrompt);
        }

        return rawBlocks.map((block) => {
          const cacheControl = parseClaudeOAuthSystemPromptCacheControl(
            block.cache_control,
          );
          const text = normalizeClaudeOAuthSystemPromptBlockText(
            typeof block.text === "string" ? block.text : "",
            expansionPrompt,
          );
          return createClaudeOAuthSystemPromptBlock({
            enabled: block.enabled !== false,
            type: "text",
            text,
            preset: detectClaudeOAuthSystemPromptPreset(text),
            cacheControlEnabled: cacheControl.enabled,
            cacheControlTTL: cacheControl.ttl,
          });
        });
      } catch (_error) {
        return createDefaultClaudeOAuthSystemPromptBlocks(expansionPrompt);
      }
    }

    function serializeClaudeOAuthSystemPromptBlocksToJSON(
      blocks: ClaudeOAuthSystemPromptBlock[],
    ): string {
      const source =
        blocks.length > 0
          ? blocks
          : [
              createClaudeOAuthSystemPromptBlock({
                enabled: false,
                preset: "custom",
                text: "",
              }),
            ];

      const rawBlocks = source.map((block) => {
        const raw: ClaudeOAuthSystemPromptRawBlock = {
          enabled: block.enabled,
          type: block.type || "text",
          text: block.text,
        };
        if (block.cacheControlEnabled) {
          raw.cache_control = {
            type: "ephemeral",
            ttl: normalizeClaudeOAuthSystemPromptCacheTTL(block.cacheControlTTL),
          };
        }
        return raw;
      });

      return JSON.stringify(rawBlocks, null, 2);
    }



    

    

    

    

    function getClaudeOAuthPresetLabel(
      preset: ClaudeOAuthSystemPromptPreset,
    ): string {
      return (
        claudeOAuthSystemPromptPresetOptions.find(
          (option) => option.value === preset,
        )?.label || t("admin.settings.gatewayForwarding.systemBlockPresetCustom")
      );
    }

    function syncClaudeOAuthSystemPromptBlocksFormField(): void {
      updatePath(['form', 'claude_oauth_system_prompt_blocks'], serializeClaudeOAuthSystemPromptBlocksToJSON(
          stateRef.current.claudeOAuthSystemPromptBlocks,
        ));
    }

    function addClaudeOAuthSystemPromptBlock(): void {
      update({ claudeOAuthSystemPromptBlocks: [...stateRef.current.claudeOAuthSystemPromptBlocks, createClaudeOAuthSystemPromptBlock({
          expanded: true,
          preset: "custom",
          text: "",
        })] });
      syncClaudeOAuthSystemPromptBlocksFormField();
    }

    function toggleClaudeOAuthSystemPromptBlock(index: number): void {
      const block = stateRef.current.claudeOAuthSystemPromptBlocks[index];
      if (!block) return;
      block.expanded = !block.expanded;
      update({ claudeOAuthSystemPromptBlocks: stateRef.current.claudeOAuthSystemPromptBlocks });
    }

    function removeClaudeOAuthSystemPromptBlock(index: number): void {
      update({ claudeOAuthSystemPromptBlocks: stateRef.current.claudeOAuthSystemPromptBlocks.filter((_, __idx) => __idx !== index) });
      syncClaudeOAuthSystemPromptBlocksFormField();
    }

    function moveClaudeOAuthSystemPromptBlock(index: number, direction: -1 | 1): void {
      const targetIndex = index + direction;
      const blocks = stateRef.current.claudeOAuthSystemPromptBlocks;
      if (targetIndex < 0 || targetIndex >= blocks.length) return;
      const current = blocks[index];
      blocks[index] = blocks[targetIndex];
      blocks[targetIndex] = current;
      update({ claudeOAuthSystemPromptBlocks: blocks });
      syncClaudeOAuthSystemPromptBlocksFormField();
    }

    function applyClaudeOAuthSystemPromptPreset(index: number, value: string | number | boolean | null): void {
      const block = stateRef.current.claudeOAuthSystemPromptBlocks[index];
      if (!block) return;
      const preset = String(value || "custom") as ClaudeOAuthSystemPromptPreset;
      block.preset = preset;
      block.type = "text";
      if (preset === "billing") {
        block.text = "{billing_header}";
        block.cacheControlEnabled = false;
        block.cacheControlTTL = "5m";
      } else if (preset === "system") {
        block.text = defaultClaudeCodeSystemPrompt;
        block.cacheControlEnabled = false;
        block.cacheControlTTL = "5m";
      } else if (preset === "expansion") {
        block.text = stateRef.current.form.claude_oauth_system_prompt.trim() || defaultClaudeCodeExpansionPrompt;
        block.cacheControlEnabled = true;
        block.cacheControlTTL = "5m";
      }
      update({ claudeOAuthSystemPromptBlocks: stateRef.current.claudeOAuthSystemPromptBlocks });
      syncClaudeOAuthSystemPromptBlocksFormField();
    }

    function markClaudeOAuthSystemPromptBlockCustom(block: ClaudeOAuthSystemPromptBlock): void {
      block.preset = detectClaudeOAuthSystemPromptPreset(block.text);
      update({ claudeOAuthSystemPromptBlocks: stateRef.current.claudeOAuthSystemPromptBlocks });
      syncClaudeOAuthSystemPromptBlocksFormField();
    }

    function resetClaudeOAuthSystemPromptBlocks(): void {
      update({ claudeOAuthSystemPromptBlocks: createDefaultClaudeOAuthSystemPromptBlocks(
        stateRef.current.form.claude_oauth_system_prompt,
      ) });
      syncClaudeOAuthSystemPromptBlocksFormField();
    }

    const schedulingThresholdPlatforms = SCHEDULING_THRESHOLD_PLATFORMS;

    // 平台限额表格的行：平台清单顺序中、已在归一化 map 里的平台（清单晚于设置加载时
    // 不渲染尚未归一化的平台，保持模板非空绑定）。
    function platformQuotaRows(map: DefaultPlatformQuotasMap | undefined): string[] {
      return listPlatformIds().filter((platform) => !!map?.[platform]);
    }

    

    // 人机验证 UI 状态：单卡片「总开关 + 服务商单选」，落库仍是三个独立
    // enabled 键（与上游一致），由下面的映射保证同一时间至多一家启用。

    

    function applyCaptchaSelection(provider: CaptchaProviderSelection | null): void {
      updatePath(['form', 'turnstile_enabled'], provider === "turnstile");
      updatePath(['form', 'tencent_captcha_enabled'], provider === "tencent");
      updatePath(['form', 'aliyun_captcha_enabled'], provider === "aliyun");
    }

    

    // Keep the settings API representation as user IDs; the selector displays emails.
    

    

    function selectCaptchaProvider(provider: CaptchaProviderSelection): void {
      update({ captchaProviderSelection: provider });
      applyCaptchaSelection(provider);
    }

    // 天御中国站与国际站是两套独立账号体系，控制台与文档入口不通用，
    // 按当前选择的站点给出对应链接，避免管理员在错误的控制台里找不到 CaptchaAppId。
    

    function syncCaptchaProviderSelection(): void {
      if (stateRef.current.form.tencent_captcha_enabled) {
        update({ captchaProviderSelection: "tencent" });
      } else if (stateRef.current.form.aliyun_captcha_enabled) {
        update({ captchaProviderSelection: "aliyun" });
      } else if (stateRef.current.form.turnstile_enabled) {
        update({ captchaProviderSelection: "turnstile" });
      }
    }

    

    

    

    // Proxies for web search emulation ProxySelector
    

    // Web Search Emulation config (loaded/saved separately)
    const DEFAULT_WEB_SEARCH_QUOTA_LIMIT = 1000;

    

    
    
    
    
    
    

    function openTestDialog() {
      update({ wsTestResult: null });
      update({ wsTestDialogOpen: true });
    }

    function toggleProviderExpand(idx: number) {
      updatePath(['expandedProviders', idx], !stateRef.current.expandedProviders[idx]);
    }

    function removeWebSearchProvider(idx: number) {
      removeIndexPath(['webSearchConfig', 'providers'], idx);
      // Re-index expandedProviders and apiKeyVisible after removal
      const newExpanded: Record<number, boolean> = {};
      const newVisible: Record<number, boolean> = {};
      for (let i = 0; i < stateRef.current.webSearchConfig.providers.length; i++) {
        const oldIdx = i >= idx ? i + 1 : i;
        newExpanded[i] = stateRef.current.expandedProviders[oldIdx] ?? false;
        newVisible[i] = stateRef.current.apiKeyVisible[oldIdx] ?? false;
      }
      Object.keys(stateRef.current.expandedProviders).forEach(
        (k) => deleteKeyPath(['expandedProviders'], Number(k)),
      );
      Object.keys(stateRef.current.apiKeyVisible).forEach((k) => deleteKeyPath(['apiKeyVisible'], Number(k)));
      update({ expandedProviders: { ...stateRef.current.expandedProviders, ...newExpanded } });
      update({ apiKeyVisible: { ...stateRef.current.apiKeyVisible, ...newVisible } });
    }

    function addWebSearchProvider() {
      const idx = stateRef.current.webSearchConfig.providers.length;
      pushPath(['webSearchConfig', 'providers'], {
        type: "brave",
        api_key: "",
        api_key_configured: false,
        quota_limit: DEFAULT_WEB_SEARCH_QUOTA_LIMIT,
        subscribed_at: null,
        proxy_id: null,
        expires_at: null,
      } as WebSearchProviderConfig);
      updatePath(['expandedProviders', idx], true);
    }

    function formatSubscribedAt(ts: number | null): string {
      if (!ts) return "";
      // Use UTC to avoid timezone drift on repeated edits
      const d = new Date(ts * 1000);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    }

    function parseSubscribedAt(dateStr: string): number | null {
      if (!dateStr) return null;
      // Parse as UTC to match formatSubscribedAt
      return Math.floor(new Date(dateStr + "T00:00:00Z").getTime() / 1000);
    }

    function quotaPercentage(provider: WebSearchProviderConfig): number {
      if (!provider.quota_limit || provider.quota_limit <= 0) return 0;
      return ((provider.quota_used ?? 0) / provider.quota_limit) * 100;
    }

    async function resetWebSearchUsage(idx: number) {
      const provider = stateRef.current.webSearchConfig.providers[idx];
      if (!provider) return;
      if (!confirm(t("admin.settings.webSearchEmulation.resetUsageConfirm")))
        return;
      try {
        await adminAPI.settings.resetWebSearchUsage({
          provider_type: provider.type,
        });
        provider.quota_used = 0;
        appStore.showSuccess(
          t("admin.settings.webSearchEmulation.resetUsageSuccess"),
        );
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
      }
    }

    async function copyApiKey(idx: number) {
      const key = stateRef.current.webSearchConfig.providers[idx]?.api_key;
      if (!key) {
        appStore.showError(
          t("admin.settings.webSearchEmulation.apiKeyPlaceholder"),
        );
        return;
      }
      try {
        await navigator.clipboard.writeText(key);
        appStore.showSuccess(t("admin.settings.webSearchEmulation.copied"));
      } catch {
        appStore.showError(t("common.error"));
      }
    }

    async function testWebSearchProvider() {
      update({ wsTestLoading: true });
      update({ wsTestResult: null });
      try {
        const query =
          stateRef.current.wsTestQuery.trim() ||
          t("admin.settings.webSearchEmulation.testDefaultQuery");
        update({ wsTestResult: await adminAPI.settings.testWebSearchEmulation(query) });
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
      } finally {
        update({ wsTestLoading: false });
      }
    }

    async function loadWebSearchConfig() {
      try {
        const [resp, proxiesResp] = await Promise.all([
          adminAPI.settings.getWebSearchEmulationConfig(),
          adminAPI.proxies.list().catch(() => ({ items: [] as Proxy[] })),
        ]);
        if (resp) {
          updatePath(['webSearchConfig', 'enabled'], resp.enabled || false);
          updatePath(['webSearchConfig', 'providers'], resp.providers || []);
        }
        update({ webSearchProxies: proxiesResp.items || [] });
      } catch (err: unknown) {
        // 404 is expected when config hasn't been created yet; show error for other failures
        const status = (err as { status?: number })?.status;
        if (status !== 404 && status !== undefined) {
          appStore.showError(extractApiErrorMessage(err, t("common.error")));
        }
      }
    }

    async function saveWebSearchConfig(): Promise<boolean> {
      try {
        for (const p of stateRef.current.webSearchConfig.providers) {
          const raw = p.quota_limit;
          if (raw != null && Number(raw) !== 0 && Number(raw) < 1) {
            appStore.showError(
              t("admin.settings.webSearchEmulation.quotaLimitMustBePositive"),
            );
            return false;
          }
        }
        const webSearchProvidersPayload = stateRef.current.webSearchConfig.providers.map(
          (p: WebSearchProviderConfig) => ({
            ...p,
            quota_limit: Number(p.quota_limit) > 0 ? Number(p.quota_limit) : null,
          }),
        );
        await adminAPI.settings.updateWebSearchEmulationConfig({
          enabled: stateRef.current.webSearchConfig.enabled,
          providers: webSearchProvidersPayload,
        });
        return true;
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
        return false;
      }
    }

    

    const registrationEmailSuffixWhitelistSeparatorKeys = new Set([
      " ",
      ",",
      "，",
      "Enter",
      "Tab",
    ]);

    function removeRegistrationEmailSuffixWhitelistTag(suffix: string) {
      update({ registrationEmailSuffixWhitelistTags: stateRef.current.registrationEmailSuffixWhitelistTags.filter(
          (item) => item !== suffix,
        ) });
    }

    function addRegistrationEmailSuffixWhitelistTag(raw: string) {
      const suffix = normalizeRegistrationEmailSuffixDomain(raw);
      if (
        !isRegistrationEmailSuffixDomainValid(suffix) ||
        stateRef.current.registrationEmailSuffixWhitelistTags.includes(suffix)
      ) {
        return;
      }
      update({ registrationEmailSuffixWhitelistTags: [
        ...stateRef.current.registrationEmailSuffixWhitelistTags,
        suffix,
      ] });
    }

    function commitRegistrationEmailSuffixWhitelistDraft() {
      if (!stateRef.current.registrationEmailSuffixWhitelistDraft) {
        return;
      }
      addRegistrationEmailSuffixWhitelistTag(
        stateRef.current.registrationEmailSuffixWhitelistDraft,
      );
      update({ registrationEmailSuffixWhitelistDraft: "" });
    }

    function handleRegistrationEmailSuffixWhitelistDraftInput() {
      update({ registrationEmailSuffixWhitelistDraft: normalizeRegistrationEmailSuffixDomain(
          stateRef.current.registrationEmailSuffixWhitelistDraft,
        ) });
    }

    function handleRegistrationEmailSuffixWhitelistDraftKeydown(
      event: ReactKeyboardEvent<HTMLInputElement>,
    ) {
      if (event.nativeEvent.isComposing) {
        return;
      }

      if (registrationEmailSuffixWhitelistSeparatorKeys.has(event.key)) {
        event.preventDefault();
        commitRegistrationEmailSuffixWhitelistDraft();
        return;
      }

      if (
        event.key === "Backspace" &&
        !stateRef.current.registrationEmailSuffixWhitelistDraft &&
        stateRef.current.registrationEmailSuffixWhitelistTags.length > 0
      ) {
        update({ registrationEmailSuffixWhitelistTags: stateRef.current.registrationEmailSuffixWhitelistTags.slice(0, -1) });
      }
    }

    function handleRegistrationEmailSuffixWhitelistPaste(event: ReactClipboardEvent<HTMLInputElement>) {
      const text = event.clipboardData?.getData("text") || "";
      if (!text.trim()) {
        return;
      }
      event.preventDefault();
      const tokens = parseRegistrationEmailSuffixWhitelistInput(text);
      for (const token of tokens) {
        addRegistrationEmailSuffixWhitelistTag(token);
      }
    }

    const forwardedClientIpHeaderSeparatorKeys = new Set([
      " ",
      ",",
      "，",
      "Enter",
      "Tab",
    ]);
    const forwardedClientIpHeaderTokenPattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
    const maxForwardedClientIpHeaders = 16;

    function normalizeForwardedClientIpHeader(raw: string): string {
      const header = raw.trim();
      if (!forwardedClientIpHeaderTokenPattern.test(header)) {
        return "";
      }

      return header
        .toLowerCase()
        .split("-")
        .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
        .join("-");
    }

    function normalizeForwardedClientIpHeaders(value: unknown): string[] {
      if (!Array.isArray(value)) {
        return [];
      }

      const headers: string[] = [];
      const seen = new Set<string>();
      for (const raw of value) {
        if (typeof raw !== "string") {
          continue;
        }
        const header = normalizeForwardedClientIpHeader(raw);
        const key = header.toLowerCase();
        if (!header || seen.has(key) || headers.length >= maxForwardedClientIpHeaders) {
          continue;
        }
        seen.add(key);
        headers.push(header);
      }
      return headers;
    }

    function removeForwardedClientIpHeader(header: string) {
      updatePath(['form', 'forwarded_client_ip_headers'], stateRef.current.form.forwarded_client_ip_headers.filter(
        (item) => item !== header,
      ));
    }

    function addForwardedClientIpHeader(raw: string): ForwardedClientIpHeaderResult {
      const header = normalizeForwardedClientIpHeader(raw);
      if (!header) {
        return "invalid";
      }
      if (
        stateRef.current.form.forwarded_client_ip_headers.some(
          (item) => item.toLowerCase() === header.toLowerCase(),
        )
      ) {
        return "duplicate";
      }
      if (stateRef.current.form.forwarded_client_ip_headers.length >= maxForwardedClientIpHeaders) {
        return "full";
      }
      updatePath(['form', 'forwarded_client_ip_headers'], [
        ...stateRef.current.form.forwarded_client_ip_headers,
        header,
      ]);
      return "added";
    }

    function showForwardedClientIpHeaderError(result: ForwardedClientIpHeaderResult) {
      if (result === "invalid") {
        appStore.showError(t("admin.settings.apiKeyAcl.forwardedClientIpHeaderInvalid"));
      } else if (result === "full") {
        appStore.showError(
          t("admin.settings.apiKeyAcl.forwardedClientIpHeadersLimit", {
            max: maxForwardedClientIpHeaders,
          }),
        );
      }
    }

    function commitForwardedClientIpHeaderDraft() {
      const draft = stateRef.current.forwardedClientIpHeaderDraft;
      if (!draft) {
        return;
      }
      const result = addForwardedClientIpHeader(draft);
      showForwardedClientIpHeaderError(result);
      update({ forwardedClientIpHeaderDraft: "" });
    }

    function handleForwardedClientIpHeaderKeydown(event: ReactKeyboardEvent<HTMLInputElement>) {
      if (event.nativeEvent.isComposing) {
        return;
      }
      if (forwardedClientIpHeaderSeparatorKeys.has(event.key)) {
        event.preventDefault();
        commitForwardedClientIpHeaderDraft();
        return;
      }
      if (
        event.key === "Backspace" &&
        !stateRef.current.forwardedClientIpHeaderDraft &&
        stateRef.current.form.forwarded_client_ip_headers.length > 0
      ) {
        popPath(['form', 'forwarded_client_ip_headers']);
      }
    }

    function handleForwardedClientIpHeaderPaste(event: ReactClipboardEvent<HTMLInputElement>) {
      const text = event.clipboardData?.getData("text") || "";
      if (!text.trim()) {
        return;
      }
      event.preventDefault();

      let error: ForwardedClientIpHeaderResult | undefined;
      for (const token of text.split(/[,，;\r\n]+/)) {
        if (!token.trim()) {
          continue;
        }
        const result = addForwardedClientIpHeader(token);
        if (result === "invalid" || result === "full") {
          error = result;
        }
      }
      if (error) {
        showForwardedClientIpHeaderError(error);
      }
    }

    // Quota notify email helpers
    const addQuotaNotifyEmail = () => {
      if (!stateRef.current.form.account_quota_notify_emails) {
        updatePath(['form', 'account_quota_notify_emails'], []);
      }
      pushPath(['form', 'account_quota_notify_emails'], {
        email: "",
        disabled: false,
        verified: true,
      });
    };

    const currentOrigin =
      typeof window !== "undefined" ? window.location.origin : "";

    function buildApiCallbackUrl(path: string): string {
      const base = (stateRef.current.form.api_base_url || currentOrigin).replace(/\/+$/, "");
      const apiRoot = base.endsWith("/api/v1") ? base : `${base}/api/v1`;
      return `${apiRoot}${path.startsWith("/") ? path : `/${path}`}`;
    }

    // LinuxDo OAuth redirect URL suggestion
    

    async function setAndCopyLinuxdoRedirectUrl() {
      const url = linuxdoRedirectUrlSuggestion;
      if (!url) return;

      updatePath(['form', 'linuxdo_connect_redirect_url'], url);
      await copyToClipboard(
        url,
        t("admin.settings.linuxdo.redirectUrlSetAndCopied"),
      );
    }

    

    

    async function setAndCopyEmailOAuthRedirectUrl(provider: EmailOAuthProvider) {
      const url =
        provider === "github"
          ? githubOAuthRedirectUrlSuggestion
          : googleOAuthRedirectUrlSuggestion;
      if (!url) return;

      if (provider === "github") {
        updatePath(['form', 'github_oauth_redirect_url'], url);
      } else {
        updatePath(['form', 'google_oauth_redirect_url'], url);
      }
      await copyToClipboard(
        url,
        localText("回调地址已写入并复制。", "Callback URL set and copied."),
      );
    }

    

    function syncWeChatConnectMode(preferredMode?: WeChatConnectMode) {
      if (stateRef.current.form.wechat_connect_mp_enabled && stateRef.current.form.wechat_connect_mobile_enabled) {
        if (preferredMode === "mobile") {
          updatePath(['form', 'wechat_connect_mp_enabled'], false);
        } else {
          updatePath(['form', 'wechat_connect_mobile_enabled'], false);
        }
      }

      const capabilities = resolveWeChatConnectModeCapabilities(
        stateRef.current.form.wechat_connect_open_enabled,
        stateRef.current.form.wechat_connect_mp_enabled,
        stateRef.current.form.wechat_connect_mobile_enabled,
        stateRef.current.form.wechat_connect_mode,
      );
      updatePath(['form', 'wechat_connect_open_enabled'], capabilities.openEnabled);
      updatePath(['form', 'wechat_connect_mp_enabled'], capabilities.mpEnabled);
      updatePath(['form', 'wechat_connect_mobile_enabled'], capabilities.mobileEnabled);
      updatePath(['form', 'wechat_connect_mode'], deriveWeChatConnectStoredMode(
        capabilities.openEnabled,
        capabilities.mpEnabled,
        capabilities.mobileEnabled,
        stateRef.current.form.wechat_connect_mode,
      ));
      updatePath(['form', 'wechat_connect_scopes'], defaultWeChatConnectScopesForMode(
        stateRef.current.form.wechat_connect_mode,
      ));
    }

    function handleWeChatOpenEnabledChange(value: boolean) {
      updatePath(['form', 'wechat_connect_open_enabled'], value);
      syncWeChatConnectMode(value ? "open" : undefined);
    }

    function handleWeChatMPEnabledChange(value: boolean) {
      updatePath(['form', 'wechat_connect_mp_enabled'], value);
      if (value) {
        updatePath(['form', 'wechat_connect_mobile_enabled'], false);
      }
      syncWeChatConnectMode(value ? "mp" : undefined);
    }

    function handleWeChatMobileEnabledChange(value: boolean) {
      updatePath(['form', 'wechat_connect_mobile_enabled'], value);
      if (value) {
        updatePath(['form', 'wechat_connect_mp_enabled'], false);
      }
      syncWeChatConnectMode(value ? "mobile" : undefined);
    }

    async function setAndCopyWeChatRedirectUrl() {
      const url = wechatRedirectUrlSuggestion;
      if (!url) return;

      updatePath(['form', 'wechat_connect_redirect_url'], url);
      await copyToClipboard(
        url,
        t("admin.settings.wechatConnect.redirectUrlSetAndCopied"),
      );
    }

    

    async function setAndCopyOIDCRedirectUrl() {
      const url = oidcRedirectUrlSuggestion;
      if (!url) return;

      updatePath(['form', 'oidc_connect_redirect_url'], url);
      await copyToClipboard(url, t("admin.settings.oidc.redirectUrlSetAndCopied"));
    }

    // Custom menu item management
    function addMenuItem() {
      pushPath(['form', 'custom_menu_items'], {
        id: "",
        label: "",
        icon_svg: "",
        url: "",
        visibility: "user",
        sort_order: stateRef.current.form.custom_menu_items.length,
      });
    }

    function removeMenuItem(index: number) {
      const next = stateRef.current.form.custom_menu_items
        .filter((_, i) => i !== index)
        .map((item, i) => ({ ...item, sort_order: i }));
      updatePath(['form', 'custom_menu_items'], next);
    }

    function moveMenuItem(index: number, direction: -1 | 1) {
      const targetIndex = index + direction;
      const items = stateRef.current.form.custom_menu_items;
      if (targetIndex < 0 || targetIndex >= items.length) return;
      const next = [...items];
      const temp = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temp;
      updatePath(['form', 'custom_menu_items'], next.map((item, i) => ({ ...item, sort_order: i })));
    }

    // Custom endpoint management
    function addEndpoint() {
      pushPath(['form', 'custom_endpoints'], { name: "", endpoint: "", description: "" });
    }

    function removeEndpoint(index: number) {
      removeIndexPath(['form', 'custom_endpoints'], index);
    }

    function addLoginAgreementDocument() {
      pushPath(['form', 'login_agreement_documents'], {
        id: `custom-${Date.now().toString(36)}`,
        title: "",
        content_md: "",
      });
    }

    function removeLoginAgreementDocument(index: number) {
      removeIndexPath(['form', 'login_agreement_documents'], index);
    }

    function normalizeLoginAgreementDocumentsForSave(): LoginAgreementDocument[] {
      return stateRef.current.form.login_agreement_documents
        .map((doc, index) => ({
          id:
            normalizeLoginAgreementDocumentId(doc.id || doc.title) ||
            `doc-${index + 1}`,
          title: doc.title.trim(),
          content_md: doc.content_md.trim(),
        }))
        .filter((doc) => doc.title || doc.content_md);
    }

    function findDuplicateLoginAgreementDocumentId(
      documents: LoginAgreementDocument[],
    ): string | null {
      const seen = new Set<string>();
      for (const doc of documents) {
        if (seen.has(doc.id)) {
          return doc.id;
        }
        seen.add(doc.id);
      }
      return null;
    }

    function formatTablePageSizeOptions(options: number[]): string {
      return options.join(", ");
    }

    function parseTablePageSizeOptionsInput(raw: string): number[] | null {
      const tokens = raw
        .split(",")
        .map((token) => token.trim())
        .filter((token) => token.length > 0);

      if (tokens.length === 0) {
        return null;
      }

      const parsed = tokens.map((token) => Number(token));
      if (parsed.some((value) => !Number.isInteger(value))) {
        return null;
      }

      const deduped = Array.from(new Set(parsed)).sort((a, b) => a - b);
      if (
        deduped.some(
          (value) => value < tablePageSizeMin || value > tablePageSizeMax,
        )
      ) {
        return null;
      }

      return deduped;
    }

    // ── codex_cli_only 黑/白名单结构化编辑（行 ↔ JSON）──

    
    
    
    
    function addCodexFingerprintRow(): void {
      update({ codexFingerprintRows: [...stateRef.current.codexFingerprintRows, { type: "header_exact", match: "", required: false }] });
    }
    function removeCodexFingerprintRow(i: number): void {
      update({ codexFingerprintRows: stateRef.current.codexFingerprintRows.filter((_, __idx) => __idx !== i) });
    }

    function parseCodexEntriesToRows(raw: string): CodexClientRow[] {
      if (!raw || !raw.trim()) return [];
      try {
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [];
        return arr.map((e) => ({
          originator: typeof e?.originator === "string" ? e.originator : "",
          uaContains: Array.isArray(e?.ua_contains)
            ? e.ua_contains
                .filter((x: unknown) => typeof x === "string")
                .join(", ")
            : "",
          skipEngineFingerprint: e?.skip_engine_fingerprint === true,
        }));
      } catch {
        return [];
      }
    }

    function serializeCodexRowsToJSON(rows: CodexClientRow[]): string {
      const entries = rows
        .map((r) => {
          const entry: {
            originator: string;
            ua_contains: string[];
            skip_engine_fingerprint?: boolean;
          } = {
            originator: r.originator.trim(),
            ua_contains: r.uaContains
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s.length > 0),
          };
          if (r.skipEngineFingerprint) entry.skip_engine_fingerprint = true;
          return entry;
        })
        .filter((e) => e.originator !== "" || e.ua_contains.length > 0);
      return entries.length > 0 ? JSON.stringify(entries) : "";
    }

    function addCodexBlacklistRow(): void {
      update({ codexBlacklistRows: [...stateRef.current.codexBlacklistRows, { originator: "", uaContains: "" }] });
    }
    function removeCodexBlacklistRow(i: number): void {
      update({ codexBlacklistRows: stateRef.current.codexBlacklistRows.filter((_, __idx) => __idx !== i) });
    }
    function addCodexWhitelistRow(): void {
      update({ codexWhitelistRows: [...stateRef.current.codexWhitelistRows, {
        originator: "",
        uaContains: "",
        skipEngineFingerprint: false,
      }] });
    }
    function removeCodexWhitelistRow(i: number): void {
      update({ codexWhitelistRows: stateRef.current.codexWhitelistRows.filter((_, __idx) => __idx !== i) });
    }

    

    

    
    // Other tabs can save this form too. Only send a security switch if the
    // operator changed it since the last successful load or save in this view.
    const securitySwitchKeys = ["totp_enabled", "passkey_enabled", "session_binding_enabled", "step_up_enabled"] as const;
    const savedSecuritySwitchesRef = useRef(new Map<(typeof securitySwitchKeys)[number], boolean>());
    function rememberSecuritySwitches() {
      for (const key of securitySwitchKeys) {
        savedSecuritySwitchesRef.current.set(key, stateRef.current.form[key]);
      }
    }

    function formatFrontendUrlAllowlist(urls: string[] | null | undefined): string {
      if (!Array.isArray(urls)) {
        return "";
      }
      return urls
        .map((entry) => String(entry || "").trim())
        .filter((entry) => entry.length > 0)
        .join("\n");
    }

    function parseFrontendUrlAllowlist(
      raw: string,
    ): { urls: string[]; invalidEntry: string | null } {
      const urls: string[] = [];
      const seen = new Set<string>();
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }
        if (trimmed.includes("#") || trimmed.includes("?") || /\s/.test(trimmed)) {
          return { urls: [], invalidEntry: trimmed };
        }
        let parsed: URL;
        try {
          parsed = new URL(trimmed);
        } catch {
          return { urls: [], invalidEntry: trimmed };
        }
        if (
          (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
          !parsed.hostname
        ) {
          return { urls: [], invalidEntry: trimmed };
        }
        const schemeSepIdx = trimmed.indexOf("://");
        const afterScheme =
          schemeSepIdx >= 0 ? trimmed.slice(schemeSepIdx + 3) : "";
        const authority = afterScheme.split(/[/?#]/)[0] || "";
        if (
          !authority ||
          authority.includes("@") ||
          authority.includes("*") ||
          authority.includes("%") ||
          authority.endsWith(":") ||
          parsed.username !== "" ||
          parsed.password !== "" ||
          parsed.search !== "" ||
          parsed.hash !== ""
        ) {
          return { urls: [], invalidEntry: trimmed };
        }
        const normalized = trimmed.replace(/\/+$/, "");
        if (!seen.has(normalized)) {
          seen.add(normalized);
          urls.push(normalized);
        }
      }
      return { urls, invalidEntry: null };
    }

    async function loadSettings() {
      update({ loading: true });
      update({ loadFailed: false });
      try {
        const settings = await adminAPI.settings.getSettings();
        update({ loadedSettings: { ...settings } });
        settings.payment_load_balance_strategy =
          settings.payment_load_balance_strategy || "round-robin";
        // Only assign non-null values from backend (null means unconfigured, keep defaults)
        for (const [key, value] of Object.entries(settings)) {
          if (value !== null && value !== undefined) {
            updatePath(['form', key], value);
          }
        }
        savedGatewayIngressTimeoutsRef.current = JSON.stringify(stateRef.current.form.gateway_ingress_timeouts);
        update({ pricingFallbackLoaded: !!settings.pricing_fallback_models
          && typeof settings.pricing_fallback_models === "object"
          && !Array.isArray(settings.pricing_fallback_models) });
        if (stateRef.current.pricingFallbackLoaded) {
          updatePath(['form', 'pricing_fallback_models'], { ...settings.pricing_fallback_models });
        }
        syncCaptchaProviderSelection();
        if (!stateRef.current.form.claude_oauth_system_prompt_blocks?.trim()) {
          updatePath(['form', 'claude_oauth_system_prompt_blocks'], defaultClaudeOAuthSystemPromptBlocks);
        }
        update({ claudeOAuthSystemPromptBlocks: parseClaudeOAuthSystemPromptBlocks(
          stateRef.current.form.claude_oauth_system_prompt_blocks,
          stateRef.current.form.claude_oauth_system_prompt,
        ) });
        syncClaudeOAuthSystemPromptBlocksFormField();
        update({ codexBlacklistRows: parseCodexEntriesToRows(
          stateRef.current.form.codex_cli_only_blacklist,
        ) });
        update({ codexWhitelistRows: parseCodexEntriesToRows(
          stateRef.current.form.codex_cli_only_whitelist,
        ) });
        updatePath(['form', 'codex_cli_only_allow_app_server_clients'], Boolean(
          settings.codex_cli_only_allow_app_server_clients,
        ));
        updatePath(['form', 'codex_cli_only_engine_fingerprint_signals'], settings.codex_cli_only_engine_fingerprint_signals || "");
        update({ codexFingerprintRows: stateRef.current.form.codex_cli_only_engine_fingerprint_signals
          ? parseFingerprintSignalsToRows(stateRef.current.form.codex_cli_only_engine_fingerprint_signals)
          : defaultFingerprintSignalRows() });
        updatePath(['form', 'login_agreement_mode'], settings.login_agreement_mode === "checkbox" ? "checkbox" : "modal");
        updatePath(['form', 'available_channels_layout'], normalizeCatalogLayout(settings.available_channels_layout));
        updatePath(['form', 'model_plaza_layout'], normalizeCatalogLayout(settings.model_plaza_layout));
        updatePath(['form', 'model_quality_inspection_enabled'], Boolean(
          settings.model_quality_inspection_enabled
        ));
        updatePath(['form', 'quality_inspection_quarantine_enabled'], Boolean(
          settings.quality_inspection_quarantine_enabled
        ));
        updatePath(['form', 'quality_inspection_quarantine_cooldown_minutes'], Number(
          settings.quality_inspection_quarantine_cooldown_minutes
        ) || 60);
        updatePath(['form', 'quality_inspection_max_requests_per_round'], Number(
          settings.quality_inspection_max_requests_per_round
        ) || 30);
        updatePath(['form', 'quality_inspection_stability_rounds'], Number(
          settings.quality_inspection_stability_rounds
        ) || 5);
        updatePath(['form', 'channel_monitor_mode'], settings.channel_monitor_mode === "v2" || settings.channel_monitor_mode === "v3"
            ? settings.channel_monitor_mode : "v1");
        updatePath(['form', 'channel_monitor_hide_throughput'], Boolean(
          settings.channel_monitor_hide_throughput
        ));
        updatePath(['form', 'payment_redeem_purchase_enabled'], Boolean(settings.payment_redeem_purchase_enabled));
        updatePath(['form', 'payment_redeem_purchase_url'], settings.payment_redeem_purchase_url || "");
        updatePath(['form', 'payment_redeem_purchase_mode'], settings.payment_redeem_purchase_mode === "iframe" ? "iframe" : "new_tab");
        updatePath(['form', 'channel_monitor_v1_enabled'], Boolean(settings.channel_monitor_v1_enabled));
        updatePath(['form', 'channel_monitor_show_quota'], Boolean(
          settings.channel_monitor_show_quota
        ));
        updatePath(['form', 'channel_monitor_hide_user_ranking'], Boolean(
          settings.channel_monitor_hide_user_ranking
        ));
        updatePath(['form', 'login_agreement_updated_at'], settings.login_agreement_updated_at || "2026-03-31");
        updatePath(['form', 'login_agreement_documents'], Array.isArray(settings.login_agreement_documents) &&
          settings.login_agreement_documents.length > 0
            ? settings.login_agreement_documents.map((doc) => ({
                id: doc.id || "",
                title: doc.title || "",
                content_md: doc.content_md || "",
              }))
            : defaultLoginAgreementDocuments());
        update({ authSourceDefaults: { ...stateRef.current.authSourceDefaults, ...buildAuthSourceDefaultsState(settings) } });
        updatePath(['form', 'payment_recharge_bonus_tiers'], normalizeRechargeBonusTiers(
          settings.payment_recharge_bonus_tiers,
        ));
        updatePath(['form', 'payment_recharge_bonus_mode'], normalizeRechargeBonusMode(
          settings.payment_recharge_bonus_mode,
        ));
        updatePath(['form', 'payment_recharge_bonus_notice'], settings.payment_recharge_bonus_notice || "");
        updatePath(['form', 'default_platform_quotas'], normalizePlatformQuotasMap(settings.default_platform_quotas));
        updatePath(['form', 'account_scheduling_thresholds'], normalizeAccountSchedulingThresholdsMap(
          settings.account_scheduling_thresholds,
        ));
        updatePath(['form', 'backend_mode_enabled'], settings.backend_mode_enabled);
        updatePath(['form', 'default_subscriptions'], normalizeDefaultSubscriptionSettings(
          settings.default_subscriptions,
        ));
        update({ registrationEmailSuffixWhitelistTags: normalizeRegistrationEmailSuffixDomains(
            settings.registration_email_suffix_whitelist,
          ) });
        updatePath(['form', 'forwarded_client_ip_headers'], normalizeForwardedClientIpHeaders(
          settings.forwarded_client_ip_headers,
        ));
        update({ forwardedClientIpHeaderDraft: "" });
        updatePath(['form', 'frontend_url_allowlist'], Array.isArray(settings.frontend_url_allowlist)
          ? [...settings.frontend_url_allowlist]
          : []);
        update({ frontendUrlAllowlistInput: formatFrontendUrlAllowlist(
          stateRef.current.form.frontend_url_allowlist,
        ) });
        update({ tablePageSizeOptionsInput: formatTablePageSizeOptions(
          Array.isArray(settings.table_page_size_options)
            ? settings.table_page_size_options
            : [10, 20, 50, 100],
        ) });
        update({ registrationEmailSuffixWhitelistDraft: "" });
        updatePath(['form', 'smtp_password'], "");
        update({ smtpPasswordManuallyEdited: false });
        updatePath(['form', 'turnstile_secret_key'], "");
        updatePath(['form', 'tencent_captcha_app_secret_key'], "");
        updatePath(['form', 'tencent_captcha_cloud_secret_id'], "");
        updatePath(['form', 'tencent_captcha_cloud_secret_key'], "");
        updatePath(['form', 'aliyun_captcha_access_key_secret'], "");
        updatePath(['form', 'linuxdo_connect_client_secret'], "");
        updatePath(['form', 'dingtalk_connect_client_secret'], "");
        updatePath(['form', 'github_oauth_client_secret'], "");
        updatePath(['form', 'google_oauth_client_secret'], "");
        updatePath(['form', 'wechat_connect_app_secret'], "");
        updatePath(['form', 'wechat_connect_open_app_secret'], "");
        updatePath(['form', 'wechat_connect_mp_app_secret'], "");
        updatePath(['form', 'wechat_connect_mobile_app_secret'], "");
        const wechatCapabilities = resolveWeChatConnectModeCapabilities(
          settings.wechat_connect_open_enabled,
          settings.wechat_connect_mp_enabled,
          settings.wechat_connect_mobile_enabled,
          settings.wechat_connect_mode,
        );
        updatePath(['form', 'wechat_connect_open_enabled'], wechatCapabilities.openEnabled);
        updatePath(['form', 'wechat_connect_mp_enabled'], wechatCapabilities.mpEnabled);
        updatePath(['form', 'wechat_connect_mobile_enabled'], wechatCapabilities.mobileEnabled);
        updatePath(['form', 'wechat_connect_mode'], deriveWeChatConnectStoredMode(
          wechatCapabilities.openEnabled,
          wechatCapabilities.mpEnabled,
          wechatCapabilities.mobileEnabled,
          settings.wechat_connect_mode,
        ));
        const legacyWeChatAppID = String(settings.wechat_connect_app_id || "").trim();
        const legacyWeChatSecretConfigured = Boolean(
          settings.wechat_connect_app_secret_configured,
        );
        if (!stateRef.current.form.wechat_connect_open_app_id && wechatCapabilities.openEnabled) {
          updatePath(['form', 'wechat_connect_open_app_id'], legacyWeChatAppID);
        }
        if (!stateRef.current.form.wechat_connect_mp_app_id && wechatCapabilities.mpEnabled) {
          updatePath(['form', 'wechat_connect_mp_app_id'], legacyWeChatAppID);
        }
        if (!stateRef.current.form.wechat_connect_mobile_app_id && wechatCapabilities.mobileEnabled) {
          updatePath(['form', 'wechat_connect_mobile_app_id'], legacyWeChatAppID);
        }
        if (
          !stateRef.current.form.wechat_connect_open_app_secret_configured &&
          wechatCapabilities.openEnabled
        ) {
          updatePath(['form', 'wechat_connect_open_app_secret_configured'], legacyWeChatSecretConfigured);
        }
        if (
          !stateRef.current.form.wechat_connect_mp_app_secret_configured &&
          wechatCapabilities.mpEnabled
        ) {
          updatePath(['form', 'wechat_connect_mp_app_secret_configured'], legacyWeChatSecretConfigured);
        }
        if (
          !stateRef.current.form.wechat_connect_mobile_app_secret_configured &&
          wechatCapabilities.mobileEnabled
        ) {
          updatePath(['form', 'wechat_connect_mobile_app_secret_configured'], legacyWeChatSecretConfigured);
        }
        updatePath(['form', 'wechat_connect_scopes'], defaultWeChatConnectScopesForMode(
          stateRef.current.form.wechat_connect_mode,
        ));
        updatePath(['form', 'oidc_connect_client_secret'], "");

        // Load OpenAI fast/flex policy rules from bulk settings.
        // 仅当 payload 真的包含该字段时填充并标记为已加载；否则保持表单空值，
        // 让 saveSettings 在未加载时跳过该字段，防止覆盖后端默认规则。
        if (
          settings.openai_fast_policy_settings &&
          Array.isArray(settings.openai_fast_policy_settings.rules)
        ) {
          updatePath(['openaiFastPolicyForm', 'rules'], settings.openai_fast_policy_settings.rules.map((rule) => ({
              ...rule,
              user_ids: rule.user_ids ? [...rule.user_ids] : [],
              model_whitelist: rule.model_whitelist
                ? [...rule.model_whitelist]
                : [],
            })));
          update({ openaiFastPolicyLoaded: true });
        }

        rememberSecuritySwitches();

        // Load web search emulation config separately
        await loadWebSearchConfig();
        if (stateRef.current.form.affiliate_enabled) await loadAffiliateUsers();
      } catch (error: unknown) {
        update({ loadFailed: true });
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.failedToLoad")),
        );
      } finally {
        update({ loading: false });
      }
    }

    async function loadSubscriptionGroups() {
      try {
        const groups = await adminAPI.groups.getAll();
        update({ subscriptionGroups: groups.filter(
          (group) =>
            group.subscription_type === "subscription" && group.status === "active",
        ) });
      } catch (_error: unknown) {
        update({ subscriptionGroups: [] });
      }
    }

    function findNextAvailableSubscriptionGroup(
      existingGroupIDs: number[],
    ): AdminGroup | undefined {
      const existing = new Set(existingGroupIDs);
      return stateRef.current.subscriptionGroups.find((group) => !existing.has(group.id));
    }

    function addDefaultSubscription() {
      if (stateRef.current.subscriptionGroups.length === 0) return;
      const candidate = findNextAvailableSubscriptionGroup(
        stateRef.current.form.default_subscriptions.map((item) => item.group_id),
      );
      if (!candidate) return;
      pushPath(['form', 'default_subscriptions'], {
        group_id: candidate.id,
        validity_days: 30,
      });
    }

    function removeDefaultSubscription(index: number) {
      removeIndexPath(['form', 'default_subscriptions'], index);
    }

    function addAuthSourceDefaultSubscription(source: AuthSourceType) {
      if (stateRef.current.subscriptionGroups.length === 0) return;
      const candidate = findNextAvailableSubscriptionGroup(
        stateRef.current.authSourceDefaults[source].subscriptions.map((item) => item.group_id),
      );
      if (!candidate) return;
      pushPath(['authSourceDefaults', source, 'subscriptions'], {
        group_id: candidate.id,
        validity_days: 30,
      });
    }

    function removeAuthSourceDefaultSubscription(
      source: AuthSourceType,
      index: number,
    ) {
      removeIndexPath(['authSourceDefaults', source, 'subscriptions'], index);
    }

    function findDuplicateDefaultSubscription(
      subscriptions: DefaultSubscriptionSetting[],
    ): DefaultSubscriptionSetting | undefined {
      const seenGroupIDs = new Set<number>();

      return subscriptions.find((item) => {
        if (seenGroupIDs.has(item.group_id)) {
          return true;
        }
        seenGroupIDs.add(item.group_id);
        return false;
      });
    }

    // 站点类型：由 subscription_enabled 与 payment_balance_disabled 两个开关派生的单选，
    // 保存时同时写回两者，避免出现「既无充值也无订阅」的组合。
    
    
    

    async function saveSettings() {
      if (stateRef.current.saving) return;
      update({ saving: true });
      try {
        const ingressRules = stateRef.current.form.gateway_ingress_timeouts;
        const affiliateFX = stateRef.current.form.affiliate_cny_per_usd.trim();
        if ((stateRef.current.form.affiliate_order_required || affiliateFX) && (!/^[0-9]{1,12}(\.[0-9]{1,12})?$/.test(affiliateFX) || Number(affiliateFX) <= 0)) {
          appStore.showError(t('admin.settings.features.affiliate.fxInvalid'));
          return;
        }
        if (ingressRules.some((rule) => !rule.domain.trim() || !Number.isSafeInteger(rule.timeout_seconds) || rule.timeout_seconds < 1)) {
          appStore.showError(t("admin.settings.gatewayIngressTimeouts.invalid"));
          return;
        }
        const probeHeaderTimeout = Number(stateRef.current.form.channel_monitor_probe_response_header_timeout_seconds);
        const probeTotalTimeout = Number(stateRef.current.form.channel_monitor_probe_total_timeout_seconds);
        if (showChannelMonitorProbeTimeouts && (
          !Number.isInteger(probeHeaderTimeout) || !Number.isInteger(probeTotalTimeout) ||
          probeHeaderTimeout < 1 || probeTotalTimeout > channelMonitorProbeTimeoutMaxSeconds ||
          probeHeaderTimeout > probeTotalTimeout
        )) {
          appStore.showError(t('admin.settings.features.channelMonitor.probeTimeoutsError', {
            max: channelMonitorProbeTimeoutMaxSeconds,
          }));
          return;
        }

        const normalizedTableDefaultPageSize = Math.floor(
          Number(stateRef.current.form.table_default_page_size),
        );
        if (
          !Number.isInteger(normalizedTableDefaultPageSize) ||
          normalizedTableDefaultPageSize < tablePageSizeMin ||
          normalizedTableDefaultPageSize > tablePageSizeMax
        ) {
          appStore.showError(
            t("admin.settings.site.tableDefaultPageSizeRangeError", {
              min: tablePageSizeMin,
              max: tablePageSizeMax,
            }),
          );
          return;
        }

        const normalizedTablePageSizeOptions = parseTablePageSizeOptionsInput(
          stateRef.current.tablePageSizeOptionsInput,
        );
        if (!normalizedTablePageSizeOptions) {
          appStore.showError(
            t("admin.settings.site.tablePageSizeOptionsFormatError", {
              min: tablePageSizeMin,
              max: tablePageSizeMax,
            }),
          );
          return;
        }

        updatePath(['form', 'table_default_page_size'], normalizedTableDefaultPageSize);
        updatePath(['form', 'table_page_size_options'], normalizedTablePageSizeOptions);

        const normalizedLoginAgreementDocuments =
          normalizeLoginAgreementDocumentsForSave();
        if (stateRef.current.form.login_agreement_enabled && normalizedLoginAgreementDocuments.length === 0) {
          appStore.showError(t('admin.settings.agreementEditor.required'));
          return;
        }
        const emptyTitleDocument = normalizedLoginAgreementDocuments.find(
          (doc) => !doc.title,
        );
        if (emptyTitleDocument) {
          appStore.showError(t('admin.settings.agreementEditor.emptyTitle'));
          return;
        }
        const duplicateLoginAgreementDocumentId =
          findDuplicateLoginAgreementDocumentId(normalizedLoginAgreementDocuments);
        if (duplicateLoginAgreementDocumentId) {
          appStore.showError(t('admin.settings.agreementEditor.duplicate', { id: duplicateLoginAgreementDocumentId }));
          return;
        }
        updatePath(['form', 'login_agreement_mode'], stateRef.current.form.login_agreement_mode === "checkbox" ? "checkbox" : "modal");
        updatePath(['form', 'login_agreement_documents'], normalizedLoginAgreementDocuments);
        updatePath(['form', 'forwarded_client_ip_headers'], normalizeForwardedClientIpHeaders(
          stateRef.current.form.forwarded_client_ip_headers,
        ));

        const normalizedDefaultSubscriptions = normalizeDefaultSubscriptionSettings(
          stateRef.current.form.default_subscriptions,
        );
        const duplicateDefaultSubscription = findDuplicateDefaultSubscription(
          normalizedDefaultSubscriptions,
        );
        if (duplicateDefaultSubscription) {
          appStore.showError(
            t("admin.settings.defaults.defaultSubscriptionsDuplicate", {
              groupId: duplicateDefaultSubscription.group_id,
            }),
          );
          return;
        }

        for (const authSource of authSourceDefaultsMeta) {
          updatePath(['authSourceDefaults', authSource.source, 'subscriptions'], normalizeDefaultSubscriptionSettings(
              stateRef.current.authSourceDefaults[authSource.source].subscriptions,
            ));
          const duplicate = findDuplicateDefaultSubscription(
            stateRef.current.authSourceDefaults[authSource.source].subscriptions,
          );
          if (duplicate) {
            appStore.showError(
              `${authSource.title}: ${t(
                "admin.settings.defaults.defaultSubscriptionsDuplicate",
                {
                  groupId: duplicate.group_id,
                },
              )}`,
            );
            return;
          }
        }

        if (stateRef.current.form.wechat_connect_mp_enabled && stateRef.current.form.wechat_connect_mobile_enabled) {
          appStore.showError(
            localText(
              "公众号和移动应用不能同时启用。",
              "Official Account and Mobile App cannot be enabled at the same time.",
            ),
          );
          return;
        }
        // Validate URL fields — novalidate disables browser-native checks, so we validate here
        const isValidHttpUrl = (url: string): boolean => {
          if (!url) return true;
          try {
            const u = new URL(url);
            return u.protocol === "http:" || u.protocol === "https:";
          } catch {
            return false;
          }
        };
        // Optional URL fields: auto-clear invalid values so they don't cause backend 400 errors
        if (!isValidHttpUrl(stateRef.current.form.frontend_url)) updatePath(['form', 'frontend_url'], "");
        if (!isValidHttpUrl(stateRef.current.form.doc_url)) updatePath(['form', 'doc_url'], "");
        const parsedFrontendUrlAllowlist = parseFrontendUrlAllowlist(
          stateRef.current.frontendUrlAllowlistInput,
        );
        if (parsedFrontendUrlAllowlist.invalidEntry) {
          appStore.showError(
            t("admin.settings.registration.frontendUrlAllowlistInvalid", {
              url: parsedFrontendUrlAllowlist.invalidEntry,
            }),
          );
          return;
        }
        updatePath(['form', 'frontend_url_allowlist'], parsedFrontendUrlAllowlist.urls);
        syncWeChatConnectMode();
        const wechatStoredMode = deriveWeChatConnectStoredMode(
          stateRef.current.form.wechat_connect_open_enabled,
          stateRef.current.form.wechat_connect_mp_enabled,
          stateRef.current.form.wechat_connect_mobile_enabled,
          stateRef.current.form.wechat_connect_mode,
        );
        const claudeOAuthSystemPromptBlocksJSON =
          serializeClaudeOAuthSystemPromptBlocksToJSON(
            stateRef.current.claudeOAuthSystemPromptBlocks,
          );
        updatePath(['form', 'claude_oauth_system_prompt_blocks'], claudeOAuthSystemPromptBlocksJSON);

        const payload: UpdateSettingsRequest = {
          registration_enabled: stateRef.current.form.registration_enabled,
          email_verify_enabled: stateRef.current.form.email_verify_enabled,
          registration_email_suffix_whitelist:
            stateRef.current.registrationEmailSuffixWhitelistTags.map((suffix) =>
              suffix.startsWith("*.") ? suffix : `@${suffix}`,
            ),
          registration_email_domain_quota_enabled:
            stateRef.current.form.registration_email_domain_quota_enabled,
          promo_code_enabled: stateRef.current.form.promo_code_enabled,
          invitation_code_enabled: stateRef.current.form.invitation_code_enabled,
          password_reset_enabled: stateRef.current.form.password_reset_enabled,
          // 清空数字框会得到空串，后端 int 字段解析空串会 400 拒绝整次保存；
          // 空/非法值回退默认 180（与后端 parseAuditLogRetentionDays("") 语义一致，0 仍表示永久保留）。
          audit_log_retention_days: Number.isFinite(stateRef.current.form.audit_log_retention_days)
            ? stateRef.current.form.audit_log_retention_days
            : 180,
          login_agreement_enabled: stateRef.current.form.login_agreement_enabled,
          login_agreement_mode: stateRef.current.form.login_agreement_mode,
          login_agreement_updated_at: stateRef.current.form.login_agreement_updated_at,
          login_agreement_documents: stateRef.current.form.login_agreement_documents,
          default_balance: stateRef.current.form.default_balance,
          affiliate_rebate_rate: Math.min(
            100,
            Math.max(0, Number(stateRef.current.form.affiliate_rebate_rate) || 0),
          ),
          affiliate_rebate_freeze_hours: Math.max(0, Math.min(720, Number(stateRef.current.form.affiliate_rebate_freeze_hours) || 0)),
          affiliate_rebate_duration_days: Math.max(0, Math.min(3650, Math.floor(Number(stateRef.current.form.affiliate_rebate_duration_days) || 0))),
          affiliate_rebate_per_invitee_cap: Math.max(0, Number(stateRef.current.form.affiliate_rebate_per_invitee_cap) || 0),
          affiliate_admin_recharge_enabled: stateRef.current.form.affiliate_admin_recharge_enabled,
          affiliate_order_required: stateRef.current.form.affiliate_order_required,
          affiliate_cny_per_usd: affiliateFX,
          default_concurrency: stateRef.current.form.default_concurrency,
          default_subscriptions: normalizedDefaultSubscriptions,
          force_email_on_third_party_signup: stateRef.current.form.force_email_on_third_party_signup,
          default_user_rpm_limit: stateRef.current.form.default_user_rpm_limit,
          async_image_user_images_per_minute: Math.max(0, Math.floor(Number(stateRef.current.form.async_image_user_images_per_minute) || 0)),
          site_name: stateRef.current.form.site_name,
          site_logo: stateRef.current.form.site_logo,
          site_subtitle: stateRef.current.form.site_subtitle,
          api_base_url: stateRef.current.form.api_base_url,
          contact_info: stateRef.current.form.contact_info,
          doc_url: stateRef.current.form.doc_url,
          home_content: stateRef.current.form.home_content,
          compact_home_enabled: stateRef.current.form.compact_home_enabled,
          backend_mode_enabled: stateRef.current.form.backend_mode_enabled,
          hide_ccs_import_button: stateRef.current.form.hide_ccs_import_button,
          table_default_page_size: stateRef.current.form.table_default_page_size,
          table_page_size_options: stateRef.current.form.table_page_size_options,
          custom_menu_items: stateRef.current.form.custom_menu_items,
          custom_endpoints: stateRef.current.form.custom_endpoints,
          frontend_url: stateRef.current.form.frontend_url,
          frontend_url_allowlist: stateRef.current.form.frontend_url_allowlist,
          smtp_host: stateRef.current.form.smtp_host,
          smtp_port: stateRef.current.form.smtp_port,
          smtp_username: stateRef.current.form.smtp_username,
          smtp_password: stateRef.current.form.smtp_password || undefined,
          smtp_from_email: stateRef.current.form.smtp_from_email,
          smtp_from_name: stateRef.current.form.smtp_from_name,
          smtp_use_tls: stateRef.current.form.smtp_use_tls,
          turnstile_enabled: stateRef.current.form.turnstile_enabled,
          turnstile_site_key: stateRef.current.form.turnstile_site_key,
          turnstile_secret_key: stateRef.current.form.turnstile_secret_key || undefined,
          tencent_captcha_enabled: stateRef.current.form.tencent_captcha_enabled,
          tencent_captcha_app_id: stateRef.current.form.tencent_captcha_app_id,
          tencent_captcha_app_secret_key:
            stateRef.current.form.tencent_captcha_app_secret_key || undefined,
          tencent_captcha_cloud_secret_id:
            stateRef.current.form.tencent_captcha_cloud_secret_id || undefined,
          tencent_captcha_cloud_secret_key:
            stateRef.current.form.tencent_captcha_cloud_secret_key || undefined,
          tencent_captcha_region: stateRef.current.form.tencent_captcha_region,
          aliyun_captcha_enabled: stateRef.current.form.aliyun_captcha_enabled,
          aliyun_captcha_access_key_id: stateRef.current.form.aliyun_captcha_access_key_id,
          aliyun_captcha_access_key_secret:
            stateRef.current.form.aliyun_captcha_access_key_secret || undefined,
          aliyun_captcha_scene_id: stateRef.current.form.aliyun_captcha_scene_id,
          aliyun_captcha_prefix: stateRef.current.form.aliyun_captcha_prefix,
          aliyun_captcha_region: stateRef.current.form.aliyun_captcha_region,
          api_key_acl_trust_forwarded_ip: stateRef.current.form.api_key_acl_trust_forwarded_ip,
          forwarded_client_ip_headers: stateRef.current.form.forwarded_client_ip_headers,
          linuxdo_connect_enabled: stateRef.current.form.linuxdo_connect_enabled,
          linuxdo_connect_client_id: stateRef.current.form.linuxdo_connect_client_id,
          linuxdo_connect_client_secret:
            stateRef.current.form.linuxdo_connect_client_secret || undefined,
          linuxdo_connect_redirect_url: stateRef.current.form.linuxdo_connect_redirect_url,
          dingtalk_connect_enabled: stateRef.current.form.dingtalk_connect_enabled,
          dingtalk_connect_client_id: stateRef.current.form.dingtalk_connect_client_id,
          dingtalk_connect_client_secret:
            stateRef.current.form.dingtalk_connect_client_secret || undefined,
          dingtalk_connect_redirect_url: stateRef.current.form.dingtalk_connect_redirect_url,
          dingtalk_connect_corp_restriction_policy:
            stateRef.current.form.dingtalk_connect_corp_restriction_policy,
          dingtalk_connect_internal_corp_id: stateRef.current.form.dingtalk_connect_internal_corp_id,
          dingtalk_connect_bypass_registration: stateRef.current.form.dingtalk_connect_bypass_registration,
          dingtalk_connect_sync_corp_email: stateRef.current.form.dingtalk_connect_sync_corp_email,
          dingtalk_connect_sync_display_name: stateRef.current.form.dingtalk_connect_sync_display_name,
          dingtalk_connect_sync_dept: stateRef.current.form.dingtalk_connect_sync_dept,
          dingtalk_connect_sync_corp_email_attr_key: stateRef.current.form.dingtalk_connect_sync_corp_email_attr_key,
          dingtalk_connect_sync_display_name_attr_key: stateRef.current.form.dingtalk_connect_sync_display_name_attr_key,
          dingtalk_connect_sync_dept_attr_key: stateRef.current.form.dingtalk_connect_sync_dept_attr_key,
          dingtalk_connect_sync_corp_email_attr_name: stateRef.current.form.dingtalk_connect_sync_corp_email_attr_name,
          dingtalk_connect_sync_display_name_attr_name: stateRef.current.form.dingtalk_connect_sync_display_name_attr_name,
          dingtalk_connect_sync_dept_attr_name: stateRef.current.form.dingtalk_connect_sync_dept_attr_name,
          wechat_connect_enabled: stateRef.current.form.wechat_connect_enabled,
          wechat_connect_app_id:
            stateRef.current.form.wechat_connect_open_app_id ||
            stateRef.current.form.wechat_connect_mp_app_id ||
            stateRef.current.form.wechat_connect_mobile_app_id ||
            stateRef.current.form.wechat_connect_app_id,
          wechat_connect_app_secret: stateRef.current.form.wechat_connect_app_secret || undefined,
          wechat_connect_open_app_id: stateRef.current.form.wechat_connect_open_app_id,
          wechat_connect_open_app_secret:
            stateRef.current.form.wechat_connect_open_app_secret || undefined,
          wechat_connect_mp_app_id: stateRef.current.form.wechat_connect_mp_app_id,
          wechat_connect_mp_app_secret:
            stateRef.current.form.wechat_connect_mp_app_secret || undefined,
          wechat_connect_mobile_app_id: stateRef.current.form.wechat_connect_mobile_app_id,
          wechat_connect_mobile_app_secret:
            stateRef.current.form.wechat_connect_mobile_app_secret || undefined,
          wechat_connect_open_enabled: stateRef.current.form.wechat_connect_open_enabled,
          wechat_connect_mp_enabled: stateRef.current.form.wechat_connect_mp_enabled,
          wechat_connect_mobile_enabled: stateRef.current.form.wechat_connect_mobile_enabled,
          wechat_connect_mode: wechatStoredMode,
          wechat_connect_scopes:
            defaultWeChatConnectScopesForMode(wechatStoredMode),
          wechat_connect_redirect_url: stateRef.current.form.wechat_connect_redirect_url,
          wechat_connect_frontend_redirect_url:
            stateRef.current.form.wechat_connect_frontend_redirect_url,
          oidc_connect_enabled: stateRef.current.form.oidc_connect_enabled,
          oidc_connect_provider_name: stateRef.current.form.oidc_connect_provider_name,
          oidc_connect_client_id: stateRef.current.form.oidc_connect_client_id,
          oidc_connect_client_secret: stateRef.current.form.oidc_connect_client_secret || undefined,
          oidc_connect_issuer_url: stateRef.current.form.oidc_connect_issuer_url,
          oidc_connect_discovery_url: stateRef.current.form.oidc_connect_discovery_url,
          oidc_connect_authorize_url: stateRef.current.form.oidc_connect_authorize_url,
          oidc_connect_token_url: stateRef.current.form.oidc_connect_token_url,
          oidc_connect_userinfo_url: stateRef.current.form.oidc_connect_userinfo_url,
          oidc_connect_jwks_url: stateRef.current.form.oidc_connect_jwks_url,
          oidc_connect_scopes: stateRef.current.form.oidc_connect_scopes,
          oidc_connect_redirect_url: stateRef.current.form.oidc_connect_redirect_url,
          oidc_connect_frontend_redirect_url:
            stateRef.current.form.oidc_connect_frontend_redirect_url,
          oidc_connect_token_auth_method: stateRef.current.form.oidc_connect_token_auth_method,
          oidc_connect_use_pkce: stateRef.current.form.oidc_connect_use_pkce,
          oidc_connect_validate_id_token: stateRef.current.form.oidc_connect_validate_id_token,
          oidc_connect_allowed_signing_algs: stateRef.current.form.oidc_connect_allowed_signing_algs,
          oidc_connect_clock_skew_seconds: stateRef.current.form.oidc_connect_clock_skew_seconds,
          oidc_connect_require_email_verified:
            stateRef.current.form.oidc_connect_require_email_verified,
          oidc_connect_userinfo_email_path: stateRef.current.form.oidc_connect_userinfo_email_path,
          oidc_connect_userinfo_id_path: stateRef.current.form.oidc_connect_userinfo_id_path,
          oidc_connect_userinfo_username_path:
            stateRef.current.form.oidc_connect_userinfo_username_path,
          github_oauth_enabled: stateRef.current.form.github_oauth_enabled,
          github_oauth_client_id: stateRef.current.form.github_oauth_client_id,
          github_oauth_client_secret:
            stateRef.current.form.github_oauth_client_secret || undefined,
          github_oauth_redirect_url: stateRef.current.form.github_oauth_redirect_url,
          github_oauth_frontend_redirect_url:
            stateRef.current.form.github_oauth_frontend_redirect_url,
          google_oauth_enabled: stateRef.current.form.google_oauth_enabled,
          google_oauth_client_id: stateRef.current.form.google_oauth_client_id,
          google_oauth_client_secret:
            stateRef.current.form.google_oauth_client_secret || undefined,
          google_oauth_redirect_url: stateRef.current.form.google_oauth_redirect_url,
          google_oauth_frontend_redirect_url:
            stateRef.current.form.google_oauth_frontend_redirect_url,
          pricing_fallback_models: stateRef.current.pricingFallbackLoaded
            ? { ...stateRef.current.form.pricing_fallback_models }
            : undefined,
          enable_model_fallback: stateRef.current.form.enable_model_fallback,
          fallback_model_anthropic: stateRef.current.form.fallback_model_anthropic,
          fallback_model_openai: stateRef.current.form.fallback_model_openai,
          fallback_model_gemini: stateRef.current.form.fallback_model_gemini,
          fallback_model_antigravity: stateRef.current.form.fallback_model_antigravity,
          grok_default_text_model:
            stateRef.current.form.grok_default_text_model.trim() || "grok-4.5",
          grok_cross_client_model_map_enabled:
            stateRef.current.form.grok_cross_client_model_map_enabled,
          grok_default_base_url_mode: stateRef.current.form.grok_default_base_url_mode,
          enable_identity_patch: stateRef.current.form.enable_identity_patch,
          identity_patch_prompt: stateRef.current.form.identity_patch_prompt,
          min_claude_code_version: stateRef.current.form.min_claude_code_version,
          max_claude_code_version: stateRef.current.form.max_claude_code_version,
          allow_ungrouped_key_scheduling: stateRef.current.form.allow_ungrouped_key_scheduling,
          enable_fingerprint_unification: stateRef.current.form.enable_fingerprint_unification,
          enable_metadata_passthrough: stateRef.current.form.enable_metadata_passthrough,
          enable_cch_signing: stateRef.current.form.enable_cch_signing,
          enable_claude_oauth_system_prompt_injection:
            stateRef.current.form.enable_claude_oauth_system_prompt_injection,
          claude_oauth_system_prompt: stateRef.current.form.claude_oauth_system_prompt?.trim()
            ? stateRef.current.form.claude_oauth_system_prompt
            : "",
          claude_oauth_system_prompt_blocks: claudeOAuthSystemPromptBlocksJSON,
          enable_anthropic_cache_ttl_1h_injection:
            stateRef.current.form.enable_anthropic_cache_ttl_1h_injection,
          rewrite_message_cache_control: stateRef.current.form.rewrite_message_cache_control,
          enable_client_dateline_normalization:
            stateRef.current.form.enable_client_dateline_normalization,
          antigravity_user_agent_version:
            stateRef.current.form.antigravity_user_agent_version?.trim() || "",
          openai_codex_user_agent:
            stateRef.current.form.openai_codex_user_agent?.trim() || "",
          openai_codex_environment_timezone:
            stateRef.current.form.openai_codex_environment_timezone?.trim() || "",
          openai_codex_egress_country:
            stateRef.current.form.openai_codex_egress_country?.trim() || "",
          openai_codex_ws_enabled: stateRef.current.form.openai_codex_ws_enabled,
          openai_codex_http_ws_enabled: stateRef.current.form.openai_codex_http_ws_enabled,
          openai_codex_safety_buffering_suppressed: stateRef.current.form.openai_codex_safety_buffering_suppressed,
          codex_residency: stateRef.current.form.codex_residency === "us" ? "us" : "off",
          codex_legacy_client_profile_compatibility_enabled:
            stateRef.current.form.codex_legacy_client_profile_compatibility_enabled,
          openai_codex_local_group_quota_enabled:
            stateRef.current.form.openai_codex_local_group_quota_enabled,
          openai_codex_client_version:
            stateRef.current.form.openai_codex_client_version?.trim() || "",
          min_codex_version: stateRef.current.form.min_codex_version?.trim() || "",
          max_codex_version: stateRef.current.form.max_codex_version?.trim() || "",
          codex_cli_only_allow_app_server_clients:
            stateRef.current.form.codex_cli_only_allow_app_server_clients,
          codex_cli_only_engine_fingerprint_signals: serializeFingerprintRowsToJSON(
            stateRef.current.codexFingerprintRows,
          ),
          codex_cli_only_blacklist: serializeCodexRowsToJSON(
            stateRef.current.codexBlacklistRows,
          ),
          codex_cli_only_whitelist: serializeCodexRowsToJSON(
            stateRef.current.codexWhitelistRows,
          ),
          // Payment configuration
          payment_enabled: stateRef.current.form.payment_enabled,
          risk_control_enabled: stateRef.current.form.risk_control_enabled,
          client_disconnect_consecutive_ban_enabled:
            stateRef.current.form.client_disconnect_consecutive_ban_enabled,
          client_disconnect_consecutive_ban_threshold: Math.min(
            1000,
            Math.max(1, Number(stateRef.current.form.client_disconnect_consecutive_ban_threshold) || 10),
          ),
          global_ip_access_control_enabled: stateRef.current.form.global_ip_access_control_enabled,
          cyber_policy_user_allowlist: stateRef.current.form.cyber_policy_user_allowlist,
          cyber_session_block_enabled: stateRef.current.form.cyber_session_block_enabled,
          cyber_session_block_ttl_seconds:
            Number(stateRef.current.form.cyber_session_block_ttl_seconds) || 3600,
          payment_min_amount: Number(stateRef.current.form.payment_min_amount) || 0,
          payment_max_amount: Number(stateRef.current.form.payment_max_amount) || 0,
          payment_daily_limit: Number(stateRef.current.form.payment_daily_limit) || 0,
          payment_max_pending_orders: Number(stateRef.current.form.payment_max_pending_orders) || 0,
          payment_order_timeout_minutes:
            Number(stateRef.current.form.payment_order_timeout_minutes) || 0,
          payment_balance_disabled: stateRef.current.form.payment_balance_disabled,
          payment_balance_recharge_multiplier:
            Number(stateRef.current.form.payment_balance_recharge_multiplier) || 1,
          payment_subscription_usd_to_cny_rate:
            Number(stateRef.current.form.payment_subscription_usd_to_cny_rate) || 0,
          payment_recharge_fee_rate: Number(stateRef.current.form.payment_recharge_fee_rate) || 0,
          payment_recharge_bonus_tiers: sanitizeRechargeBonusTiersForSubmit(
            stateRef.current.form.payment_recharge_bonus_tiers,
          ),
          payment_recharge_bonus_mode: stateRef.current.form.payment_recharge_bonus_mode,
          payment_recharge_bonus_notice: stateRef.current.form.payment_recharge_bonus_notice,
          payment_enabled_types: stateRef.current.form.payment_enabled_types,
          payment_load_balance_strategy: stateRef.current.form.payment_load_balance_strategy,
          payment_product_name_prefix: stateRef.current.form.payment_product_name_prefix,
          payment_product_name_suffix: stateRef.current.form.payment_product_name_suffix,
          payment_help_image_url: stateRef.current.form.payment_help_image_url,
          payment_help_text: stateRef.current.form.payment_help_text,
          payment_redeem_purchase_enabled: stateRef.current.form.payment_redeem_purchase_enabled,
          payment_redeem_purchase_url: stateRef.current.form.payment_redeem_purchase_url,
          payment_redeem_purchase_mode: stateRef.current.form.payment_redeem_purchase_mode,
          payment_cancel_rate_limit_enabled: stateRef.current.form.payment_cancel_rate_limit_enabled,
          payment_cancel_rate_limit_max:
            Number(stateRef.current.form.payment_cancel_rate_limit_max) || 10,
          payment_cancel_rate_limit_window:
            Number(stateRef.current.form.payment_cancel_rate_limit_window) || 1,
          payment_cancel_rate_limit_unit: stateRef.current.form.payment_cancel_rate_limit_unit,
          payment_cancel_rate_limit_window_mode:
            stateRef.current.form.payment_cancel_rate_limit_window_mode,
          payment_alipay_force_qrcode: stateRef.current.form.payment_alipay_force_qrcode,
          payment_alipay_mobile_precreate_deep_link:
            stateRef.current.form.payment_alipay_mobile_precreate_deep_link,
          openai_low_upstream_rate_priority_enabled:
            stateRef.current.form.openai_low_upstream_rate_priority_enabled,
          openai_oauth_scheduling_rate_multiplier:
            stateRef.current.form.openai_oauth_scheduling_rate_multiplier,
          openai_advanced_scheduler_enabled: stateRef.current.form.openai_advanced_scheduler_enabled,
          openai_advanced_scheduler_sticky_weighted_enabled:
            stateRef.current.form.openai_advanced_scheduler_sticky_weighted_enabled,
          openai_advanced_scheduler_subscription_priority_enabled:
            stateRef.current.form.openai_advanced_scheduler_subscription_priority_enabled,
          openai_advanced_scheduler_lb_top_k:
            stateRef.current.form.openai_advanced_scheduler_lb_top_k.trim(),
          openai_advanced_scheduler_weight_priority:
            stateRef.current.form.openai_advanced_scheduler_weight_priority.trim(),
          openai_advanced_scheduler_weight_load:
            stateRef.current.form.openai_advanced_scheduler_weight_load.trim(),
          openai_advanced_scheduler_weight_queue:
            stateRef.current.form.openai_advanced_scheduler_weight_queue.trim(),
          openai_advanced_scheduler_weight_error_rate:
            stateRef.current.form.openai_advanced_scheduler_weight_error_rate.trim(),
          openai_advanced_scheduler_weight_ttft:
            stateRef.current.form.openai_advanced_scheduler_weight_ttft.trim(),
          openai_advanced_scheduler_weight_reset:
            stateRef.current.form.openai_advanced_scheduler_weight_reset.trim(),
          openai_advanced_scheduler_weight_quota_headroom:
            stateRef.current.form.openai_advanced_scheduler_weight_quota_headroom.trim(),
          openai_advanced_scheduler_weight_upstream_cost:
            stateRef.current.form.openai_advanced_scheduler_weight_upstream_cost.trim(),
          openai_advanced_scheduler_weight_previous_response:
            stateRef.current.form.openai_advanced_scheduler_weight_previous_response.trim(),
          openai_advanced_scheduler_weight_session_sticky:
            stateRef.current.form.openai_advanced_scheduler_weight_session_sticky.trim(),
          // 余额、订阅到期与账号限额通知
          balance_low_notify_enabled: stateRef.current.form.balance_low_notify_enabled,
          balance_low_notify_threshold:
            Number(stateRef.current.form.balance_low_notify_threshold) || 0,
          balance_low_notify_recharge_url: (updatePath(['form', 'balance_low_notify_recharge_url'], stateRef.current.form.balance_low_notify_recharge_url || currentOrigin), stateRef.current.form.balance_low_notify_recharge_url || currentOrigin),
          subscription_expiry_notify_enabled:
            stateRef.current.form.subscription_expiry_notify_enabled,
          account_quota_notify_enabled: stateRef.current.form.account_quota_notify_enabled,
          account_quota_notify_emails: (
            stateRef.current.form.account_quota_notify_emails || []
          ).filter((e) => e.email.trim() !== ""),
          // Model Quality Inspection feature switches
          model_quality_inspection_enabled: Boolean(stateRef.current.form.model_quality_inspection_enabled),
          quality_inspection_quarantine_enabled: Boolean(stateRef.current.form.quality_inspection_quarantine_enabled),
          quality_inspection_quarantine_cooldown_minutes:
            Number(stateRef.current.form.quality_inspection_quarantine_cooldown_minutes) || 60,
          quality_inspection_max_requests_per_round:
            Number(stateRef.current.form.quality_inspection_max_requests_per_round) || 30,
          quality_inspection_stability_rounds:
            Number(stateRef.current.form.quality_inspection_stability_rounds) || 5,
          // Channel Monitor feature switch
          channel_monitor_enabled: stateRef.current.form.channel_monitor_enabled,
          channel_monitor_mode: stateRef.current.form.channel_monitor_mode,
          channel_monitor_default_interval_seconds:
            Number(stateRef.current.form.channel_monitor_default_interval_seconds) || 60,
          channel_monitor_probe_response_header_timeout_seconds:
            showChannelMonitorProbeTimeouts ? probeHeaderTimeout : undefined,
          channel_monitor_probe_total_timeout_seconds:
            showChannelMonitorProbeTimeouts ? probeTotalTimeout : undefined,
          channel_monitor_hide_throughput: Boolean(stateRef.current.form.channel_monitor_hide_throughput),
          channel_monitor_show_quota: Boolean(stateRef.current.form.channel_monitor_show_quota),
          channel_monitor_v1_enabled: Boolean(stateRef.current.form.channel_monitor_v1_enabled),
          channel_monitor_hide_user_ranking: Boolean(stateRef.current.form.channel_monitor_hide_user_ranking),
          // Available Channels feature switch
          available_channels_enabled: stateRef.current.form.available_channels_enabled,
          available_channels_layout: stateRef.current.form.available_channels_layout,
          // Subscription feature switch
          subscription_enabled: stateRef.current.form.subscription_enabled,
          // Model Plaza feature switches + description
          model_plaza_enabled: stateRef.current.form.model_plaza_enabled,
          model_plaza_layout: stateRef.current.form.model_plaza_layout,
          model_plaza_require_auth: stateRef.current.form.model_plaza_require_auth,
          model_plaza_description: stateRef.current.form.model_plaza_description,
          plugin_management_enabled: stateRef.current.form.plugin_management_enabled,
          // Affiliate (邀请返利) feature switch
          affiliate_enabled: stateRef.current.form.affiliate_enabled,
          allow_user_view_error_requests: stateRef.current.form.allow_user_view_error_requests,
        };

        // 仅当 openai_fast_policy_settings 已成功从后端加载时才回写，
        // 否则省略整个字段，让后端保留既有规则（含默认值）。
        if (stateRef.current.openaiFastPolicyLoaded) {
          payload.openai_fast_policy_settings = {
            ...(stateRef.current.loadedSettings.openai_fast_policy_settings ?? {}),
            rules: stateRef.current.openaiFastPolicyForm.rules.map((rule) => {
              const whitelist = (rule.model_whitelist || [])
                .map((p) => p.trim())
                .filter((p) => p !== "");
              const hasWhitelist = whitelist.length > 0;
              return {
                ...rule,
                service_tier: rule.service_tier,
                action: rule.action,
                scope: rule.scope,
                user_ids:
                  rule.user_ids && rule.user_ids.length > 0
                    ? [...rule.user_ids]
                    : undefined,
                error_message:
                  rule.action === "block" ? rule.error_message : undefined,
                model_whitelist: hasWhitelist ? whitelist : undefined,
                fallback_action: hasWhitelist
                  ? rule.fallback_action || "pass"
                  : undefined,
                fallback_error_message:
                  hasWhitelist && rule.fallback_action === "block"
                    ? rule.fallback_error_message
                    : undefined,
              };
            }),
          };
        }

        payload.default_platform_quotas = sanitizePlatformQuotasMap(stateRef.current.form.default_platform_quotas);
        payload.account_scheduling_thresholds = sanitizeAccountSchedulingThresholdsMap(
          stateRef.current.form.account_scheduling_thresholds,
        );
        appendAuthSourceDefaultsToUpdateRequest(payload, stateRef.current.authSourceDefaults);
        if (JSON.stringify(ingressRules) !== savedGatewayIngressTimeoutsRef.current) {
          payload.gateway_ingress_timeouts = ingressRules;
        }
        if (!stateRef.current.pricingFallbackLoaded) delete payload.pricing_fallback_models;
        for (const [key, value] of Object.entries(stateRef.current.loadedSettings)) {
          if (key !== 'gateway_ingress_timeouts' && key !== 'openai_codex_client_version_synced' && key !== 'openai_codex_version_auto_sync_enabled' && !(securitySwitchKeys as readonly string[]).includes(key) && !(key in payload)) {
            (payload as Record<string, unknown>)[key] = value;
          }
        }
        for (const [key, saved] of savedSecuritySwitchesRef.current) {
          if (stateRef.current.form[key] !== saved) {
            (payload as Record<string, unknown>)[key] = stateRef.current.form[key];
          }
        }

        if (stateRef.current.activeTab === 'identity' || outboundIdentitySettings.current?.isDirty) {
          await outboundIdentitySettings.current?.save();
        }
        const updated = await settingsStepUp.run(() =>
          adminAPI.settings.updateSettings(payload),
        );
        update({ loadedSettings: { ...stateRef.current.loadedSettings, ...updated } });
        for (const [key, value] of Object.entries(updated)) {
          if (key === "openai_fast_policy_settings") continue;
          if (value !== null && value !== undefined) {
            (stateRef.current.form as Record<string, unknown>)[key] = value;
          }
        }
        savedGatewayIngressTimeoutsRef.current = JSON.stringify(stateRef.current.form.gateway_ingress_timeouts);
        if (updated.pricing_fallback_models) {
          updatePath(['form', 'pricing_fallback_models'], { ...updated.pricing_fallback_models });
        }
        rememberSecuritySwitches();
        if (updated.openai_oauth_scheduling_rate_multiplier === null) {
          (stateRef.current.form as unknown as Record<string, unknown>).openai_oauth_scheduling_rate_multiplier = null;
        }
        update({ authSourceDefaults: { ...stateRef.current.authSourceDefaults, ...buildAuthSourceDefaultsState(updated) } });
        await outboundIdentitySettings.current?.refresh();
        updatePath(['form', 'default_platform_quotas'], normalizePlatformQuotasMap(updated.default_platform_quotas));
        updatePath(['form', 'account_scheduling_thresholds'], normalizeAccountSchedulingThresholdsMap(
          updated.account_scheduling_thresholds,
        ));
        update({ registrationEmailSuffixWhitelistTags: normalizeRegistrationEmailSuffixDomains(
            updated.registration_email_suffix_whitelist,
          ) });
        updatePath(['form', 'forwarded_client_ip_headers'], normalizeForwardedClientIpHeaders(
          updated.forwarded_client_ip_headers,
        ));
        update({ forwardedClientIpHeaderDraft: "" });
        updatePath(['form', 'frontend_url_allowlist'], Array.isArray(updated.frontend_url_allowlist)
          ? [...updated.frontend_url_allowlist]
          : []);
        update({ frontendUrlAllowlistInput: formatFrontendUrlAllowlist(
          stateRef.current.form.frontend_url_allowlist,
        ) });
        update({ tablePageSizeOptionsInput: formatTablePageSizeOptions(
          Array.isArray(updated.table_page_size_options)
            ? updated.table_page_size_options
            : [10, 20, 50, 100],
        ) });
        update({ registrationEmailSuffixWhitelistDraft: "" });
        updatePath(['form', 'smtp_password'], "");
        update({ smtpPasswordManuallyEdited: false });
        updatePath(['form', 'turnstile_secret_key'], "");
        updatePath(['form', 'aliyun_captcha_access_key_secret'], "");
        updatePath(['form', 'linuxdo_connect_client_secret'], "");
        updatePath(['form', 'dingtalk_connect_client_secret'], "");
        updatePath(['form', 'github_oauth_client_secret'], "");
        updatePath(['form', 'google_oauth_client_secret'], "");
        updatePath(['form', 'wechat_connect_app_secret'], "");
        updatePath(['form', 'wechat_connect_open_app_secret'], "");
        updatePath(['form', 'wechat_connect_mp_app_secret'], "");
        updatePath(['form', 'wechat_connect_mobile_app_secret'], "");
        const updatedWechatCapabilities = resolveWeChatConnectModeCapabilities(
          updated.wechat_connect_open_enabled,
          updated.wechat_connect_mp_enabled,
          updated.wechat_connect_mobile_enabled,
          updated.wechat_connect_mode,
        );
        updatePath(['form', 'wechat_connect_open_enabled'], updatedWechatCapabilities.openEnabled);
        updatePath(['form', 'wechat_connect_mp_enabled'], updatedWechatCapabilities.mpEnabled);
        updatePath(['form', 'wechat_connect_mobile_enabled'], updatedWechatCapabilities.mobileEnabled);
        updatePath(['form', 'wechat_connect_mode'], deriveWeChatConnectStoredMode(
          updatedWechatCapabilities.openEnabled,
          updatedWechatCapabilities.mpEnabled,
          updatedWechatCapabilities.mobileEnabled,
          updated.wechat_connect_mode,
        ));
        updatePath(['form', 'wechat_connect_scopes'], defaultWeChatConnectScopesForMode(
          stateRef.current.form.wechat_connect_mode,
        ));
        updatePath(['form', 'oidc_connect_client_secret'], "");
        // Refresh OpenAI fast/flex policy from server response
        if (
          updated.openai_fast_policy_settings &&
          Array.isArray(updated.openai_fast_policy_settings.rules)
        ) {
          updatePath(['openaiFastPolicyForm', 'rules'], updated.openai_fast_policy_settings.rules.map((rule) => ({
              ...rule,
              user_ids: rule.user_ids ? [...rule.user_ids] : [],
              model_whitelist: rule.model_whitelist
                ? [...rule.model_whitelist]
                : [],
            })));
          update({ openaiFastPolicyLoaded: true });
        }
        // Save web search emulation config separately (errors handled internally)
        const wsOk = await saveWebSearchConfig();
        // Persist provider draft switches/types/order only after the settings save succeeds.
        const providerRequests = collectProviderUpdateRequests();
        if (providerRequests.length > 0) {
          try {
            await Promise.all(
              providerRequests.map((item) =>
                adminAPI.payment.updateProvider(item.id, item.payload),
              ),
            );
            await loadProviders();
          } catch (err: unknown) {
            appStore.showError(
              extractI18nErrorMessage(err, t, "payment.errors", t("common.error")),
            );
            await loadProviders();
            return;
          }
        }
        // Refresh cached settings so sidebar/header update immediately
        appStore.clearPublicSettingsCache();
        await appStore.fetchPublicSettings(true);
        await adminSettingsStore.fetch(true);
        if (wsOk) {
          appStore.showSuccess(t("admin.settings.settingsSaved"));
        }
      } catch (error: unknown) {
        // 用户取消 step-up 验证：静默返回，不弹错误
        if (isStepUpCancelled(error)) {
          return;
        }
        if (isStepUpBlocked(error)) {
          appStore.showError(
            stepUpBlockReason(error) === "STEP_UP_ADMIN_API_KEY_FORBIDDEN"
              ? t("stepUp.adminApiKeyForbidden")
              : t("stepUp.notEnabled"),
          );
          return;
        }
        // 开启 step-up 开关但本人未启用 2FA：给出可操作的专用提示
        if (
          (error as { reason?: string })?.reason === "STEP_UP_ENABLE_REQUIRES_TOTP"
        ) {
          appStore.showError(t("admin.settings.security.stepUpEnableRequiresTotp"));
          return;
        }
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.failedToSave")),
        );
      } finally {
        update({ saving: false });
      }
    }

    async function testSmtpConnection() {
      update({ testingSmtp: true });
      try {
        const smtpPasswordForTest = stateRef.current.smtpPasswordManuallyEdited
          ? stateRef.current.form.smtp_password
          : "";
        const result = await adminAPI.settings.testSmtpConnection({
          smtp_host: stateRef.current.form.smtp_host,
          smtp_port: stateRef.current.form.smtp_port,
          smtp_username: stateRef.current.form.smtp_username,
          smtp_password: smtpPasswordForTest,
          smtp_use_tls: stateRef.current.form.smtp_use_tls,
        });
        // API returns { message: "..." } on success, errors are thrown as exceptions
        appStore.showSuccess(
          result.message || t("admin.settings.smtpConnectionSuccess"),
        );
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.failedToTestSmtp")),
        );
      } finally {
        update({ testingSmtp: false });
      }
    }

    async function sendTestEmail() {
      if (!stateRef.current.testEmailAddress) {
        appStore.showError(t("admin.settings.testEmail.enterRecipientHint"));
        return;
      }

      update({ sendingTestEmail: true });
      try {
        const smtpPasswordForSend = stateRef.current.smtpPasswordManuallyEdited
          ? stateRef.current.form.smtp_password
          : "";
        const result = await adminAPI.settings.sendTestEmail({
          email: stateRef.current.testEmailAddress,
          smtp_host: stateRef.current.form.smtp_host,
          smtp_port: stateRef.current.form.smtp_port,
          smtp_username: stateRef.current.form.smtp_username,
          smtp_password: smtpPasswordForSend,
          smtp_from_email: stateRef.current.form.smtp_from_email,
          smtp_from_name: stateRef.current.form.smtp_from_name,
          smtp_use_tls: stateRef.current.form.smtp_use_tls,
        });
        // API returns { message: "..." } on success, errors are thrown as exceptions
        appStore.showSuccess(result.message || t("admin.settings.testEmailSent"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.failedToSendTestEmail")),
        );
      } finally {
        update({ sendingTestEmail: false });
      }
    }

    // Admin API Key 方法
    async function loadAdminApiKey() {
      update({ adminApiKeyLoading: true });
      try {
        const status = await adminAPI.settings.getAdminApiKey();
        update({ adminApiKeyExists: status.exists });
        update({ adminApiKeyMasked: status.masked_key });
      } catch (_error: unknown) {
        // Silent fail - admin API key status is non-critical
      } finally {
        update({ adminApiKeyLoading: false });
      }
    }

    async function createAdminApiKey() {
      if (!stateRef.current.adminApiKeyExists) return;
      update({ adminApiKeyOperating: true });
      try {
        const result = await settingsStepUp.run(() => adminAPI.settings.regenerateAdminApiKey());
        update({ newAdminApiKey: result.key });
        update({ adminApiKeyExists: true });
        update({ adminApiKeyMasked: result.key.substring(0, 10) + "..." + result.key.slice(-4) });
        appStore.showSuccess(t("admin.settings.adminApiKey.keyGenerated"));
      } catch (error: unknown) {
        if (isStepUpCancelled(error)) return;
        appStore.showError(extractApiErrorMessage(error, t("common.error")));
      } finally {
        update({ adminApiKeyOperating: false });
      }
    }

    async function regenerateAdminApiKey() {
      if (!confirm(t("admin.settings.adminApiKey.regenerateConfirm"))) return;
      await createAdminApiKey();
    }

    async function deleteAdminApiKey() {
      if (!confirm(t("admin.settings.adminApiKey.deleteConfirm"))) return;
      update({ adminApiKeyOperating: true });
      try {
        await settingsStepUp.run(() => adminAPI.settings.deleteAdminApiKey());
        update({ adminApiKeyExists: false });
        update({ adminApiKeyMasked: "" });
        update({ newAdminApiKey: "" });
        appStore.showSuccess(t("admin.settings.adminApiKey.keyDeleted"));
      } catch (error: unknown) {
        if (isStepUpCancelled(error)) return;
        appStore.showError(extractApiErrorMessage(error, t("common.error")));
      } finally {
        update({ adminApiKeyOperating: false });
      }
    }

    function copyNewKey() {
      navigator.clipboard
        .writeText(stateRef.current.newAdminApiKey)
        .then(() => {
          appStore.showSuccess(t("admin.settings.adminApiKey.keyCopied"));
        })
        .catch(() => {
          appStore.showError(t("common.copyFailed"));
        });
    }

    async function loadOllamaCloudUsageSettings() {
      update({ ollamaCloudUsageLoading: true });
      try {
        update({ ollamaCloudUsageForm: { ...stateRef.current.ollamaCloudUsageForm, ...await adminAPI.accounts.getOllamaCloudUsageSettings(), } });
      } catch (_error: unknown) {
        // Keep the fail-safe disabled defaults when this optional setting cannot be loaded.
      } finally {
        update({ ollamaCloudUsageLoading: false });
      }
    }

    async function saveOllamaCloudUsageSettings() {
      update({ ollamaCloudUsageSaving: true });
      try {
        const updated = await adminAPI.accounts.updateOllamaCloudUsageSettings({
          ...stateRef.current.ollamaCloudUsageForm,
        });
        update({ ollamaCloudUsageForm: { ...stateRef.current.ollamaCloudUsageForm, ...updated } });
        appStore.showSuccess(t("admin.settings.ollamaCloudUsage.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.ollamaCloudUsage.saveFailed")),
        );
      } finally {
        update({ ollamaCloudUsageSaving: false });
      }
    }

    // Overload Cooldown 方法
    async function loadOverloadCooldownSettings() {
      update({ overloadCooldownLoading: true });
      try {
        const settings = await adminAPI.settings.getOverloadCooldownSettings();
        update({ overloadCooldownForm: { ...stateRef.current.overloadCooldownForm, ...settings } });
      } catch (_error: unknown) {
        // Silent fail - settings will use defaults
      } finally {
        update({ overloadCooldownLoading: false });
      }
    }

    async function saveOverloadCooldownSettings() {
      update({ overloadCooldownSaving: true });
      try {
        const updated = await adminAPI.settings.updateOverloadCooldownSettings({
          enabled: stateRef.current.overloadCooldownForm.enabled,
          cooldown_minutes: stateRef.current.overloadCooldownForm.cooldown_minutes,
        });
        update({ overloadCooldownForm: { ...stateRef.current.overloadCooldownForm, ...updated } });
        appStore.showSuccess(t("admin.settings.overloadCooldown.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(
            error,
            t("admin.settings.overloadCooldown.saveFailed"),
          ),
        );
      } finally {
        update({ overloadCooldownSaving: false });
      }
    }

    // Panel API Rate Limit 方法
    async function loadPanelRateLimitSettings() {
      update({ panelRateLimitLoading: true });
      try {
        const settings = await adminAPI.settings.getPanelRateLimitSettings();
        update({ panelRateLimitForm: { ...stateRef.current.panelRateLimitForm, ...settings } });
      } catch (_error: unknown) {
        // Silent fail - settings will use defaults
      } finally {
        update({ panelRateLimitLoading: false });
      }
    }

    async function savePanelRateLimitSettings() {
      update({ panelRateLimitSaving: true });
      try {
        const updated = await adminAPI.settings.updatePanelRateLimitSettings({
          enabled: stateRef.current.panelRateLimitForm.enabled,
          user_rpm: stateRef.current.panelRateLimitForm.user_rpm,
          heavy_rpm: stateRef.current.panelRateLimitForm.heavy_rpm,
          exempt_admin: stateRef.current.panelRateLimitForm.exempt_admin,
          public_ip_rpm: stateRef.current.panelRateLimitForm.public_ip_rpm,
        });
        update({ panelRateLimitForm: { ...stateRef.current.panelRateLimitForm, ...updated } });
        appStore.showSuccess(t("admin.settings.panelRateLimit.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(
            error,
            t("admin.settings.panelRateLimit.saveFailed"),
          ),
        );
      } finally {
        update({ panelRateLimitSaving: false });
      }
    }

    // Rate Limit Cooldown (429) 方法
    async function loadRateLimit429CooldownSettings() {
      update({ rateLimit429CooldownLoading: true });
      try {
        const settings = await adminAPI.settings.getRateLimit429CooldownSettings();
        update({ rateLimit429CooldownForm: { ...stateRef.current.rateLimit429CooldownForm, ...settings } });
      } catch (_error: unknown) {
        // Silent fail - settings will use defaults
      } finally {
        update({ rateLimit429CooldownLoading: false });
      }
    }

    async function saveRateLimit429CooldownSettings() {
      update({ rateLimit429CooldownSaving: true });
      try {
        const updated = await adminAPI.settings.updateRateLimit429CooldownSettings({
          enabled: stateRef.current.rateLimit429CooldownForm.enabled,
          cooldown_seconds: stateRef.current.rateLimit429CooldownForm.cooldown_seconds,
        });
        update({ rateLimit429CooldownForm: { ...stateRef.current.rateLimit429CooldownForm, ...updated } });
        appStore.showSuccess(t("admin.settings.rateLimit429Cooldown.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(
            error,
            t("admin.settings.rateLimit429Cooldown.saveFailed"),
          ),
        );
      } finally {
        update({ rateLimit429CooldownSaving: false });
      }
    }

    // Stream Timeout 方法
    async function loadStreamTimeoutSettings() {
      update({ streamTimeoutLoading: true });
      try {
        const settings = await adminAPI.settings.getStreamTimeoutSettings();
        update({ streamTimeoutForm: { ...stateRef.current.streamTimeoutForm, ...settings } });
      } catch (_error: unknown) {
        // Silent fail - settings will use defaults
      } finally {
        update({ streamTimeoutLoading: false });
      }
    }

    async function saveStreamTimeoutSettings() {
      update({ streamTimeoutSaving: true });
      try {
        const updated = await adminAPI.settings.updateStreamTimeoutSettings({
          enabled: stateRef.current.streamTimeoutForm.enabled,
          action: stateRef.current.streamTimeoutForm.action,
          temp_unsched_minutes: stateRef.current.streamTimeoutForm.temp_unsched_minutes,
          threshold_count: stateRef.current.streamTimeoutForm.threshold_count,
          threshold_window_minutes: stateRef.current.streamTimeoutForm.threshold_window_minutes,
        });
        update({ streamTimeoutForm: { ...stateRef.current.streamTimeoutForm, ...updated } });
        appStore.showSuccess(t("admin.settings.streamTimeout.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(
            error,
            t("admin.settings.streamTimeout.saveFailed"),
          ),
        );
      } finally {
        update({ streamTimeoutSaving: false });
      }
    }

    // Rectifier 方法
    async function loadRectifierSettings() {
      update({ rectifierLoading: true });
      try {
        const settings = await adminAPI.settings.getRectifierSettings();
        update({ rectifierForm: { ...stateRef.current.rectifierForm, ...settings } });
        // 确保 patterns 是数组（旧数据可能为 null）
        if (!Array.isArray(stateRef.current.rectifierForm.apikey_signature_patterns)) {
          updatePath(['rectifierForm', 'apikey_signature_patterns'], []);
        }
      } catch (_error: unknown) {
        // Silent fail - settings will use defaults
      } finally {
        update({ rectifierLoading: false });
      }
    }

    async function saveRectifierSettings() {
      update({ rectifierSaving: true });
      try {
        const updated = await adminAPI.settings.updateRectifierSettings({
          enabled: stateRef.current.rectifierForm.enabled,
          thinking_signature_enabled: stateRef.current.rectifierForm.thinking_signature_enabled,
          thinking_budget_enabled: stateRef.current.rectifierForm.thinking_budget_enabled,
          apikey_signature_enabled: stateRef.current.rectifierForm.apikey_signature_enabled,
          apikey_signature_patterns: stateRef.current.rectifierForm.apikey_signature_patterns.filter(
            (p) => p.trim() !== "",
          ),
        });
        update({ rectifierForm: { ...stateRef.current.rectifierForm, ...updated } });
        if (!Array.isArray(stateRef.current.rectifierForm.apikey_signature_patterns)) {
          updatePath(['rectifierForm', 'apikey_signature_patterns'], []);
        }
        appStore.showSuccess(t("admin.settings.rectifier.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.rectifier.saveFailed")),
        );
      } finally {
        update({ rectifierSaving: false });
      }
    }

    

    

    // Beta Policy 方法
    const betaDisplayNames: Record<string, string> = {
      "fast-mode-2026-02-01": "Fast Mode",
      "context-1m-2025-08-07": "Context 1M",
    };

    // 快捷预设：按 beta_token 定义预设方案
    const betaPresets: Record<
      string,
      Array<{
        label: string;
        description: string;
        action: "pass" | "filter" | "block";
        model_whitelist: string[];
        fallback_action: "pass" | "filter" | "block";
      }>
    > = {
      "context-1m-2025-08-07": [
        {
          label: t("admin.settings.betaPolicy.presetOpusOnly"),
          description: t("admin.settings.betaPolicy.presetOpusOnlyDesc"),
          action: "pass",
          model_whitelist: ["claude-opus-4-6"],
          fallback_action: "filter",
        },
      ],
    };

    // 常用模型模式（具体 ID + 通配符示例）
    const commonModelPatterns = [
      "claude-opus-4-6",
      "claude-sonnet-4-6",
      "claude-opus-*",
      "claude-sonnet-*",
    ];

    function getBetaDisplayName(token: string): string {
      return betaDisplayNames[token] || token;
    }

    function applyBetaPreset(
      rule: any,
      preset: {
        action: "pass" | "filter" | "block";
        model_whitelist: string[];
        fallback_action: "pass" | "filter" | "block";
      },
    ) {
      rule.action = preset.action;
      rule.model_whitelist = [...preset.model_whitelist];
      rule.fallback_action = preset.fallback_action;
      update({ betaPolicyForm: { ...stateRef.current.betaPolicyForm, rules: [...stateRef.current.betaPolicyForm.rules] } });
    }

    function addQuickPattern(rule: any, pattern: string) {
      if (!rule.model_whitelist) rule.model_whitelist = [];
      if (rule.model_whitelist.includes(pattern)) return;
      rule.model_whitelist.push(pattern);
      update({ betaPolicyForm: { ...stateRef.current.betaPolicyForm, rules: [...stateRef.current.betaPolicyForm.rules] } });
    }

    async function loadBetaPolicySettings() {
      update({ betaPolicyLoading: true });
      try {
        const settings = await adminAPI.settings.getBetaPolicySettings();
        updatePath(['betaPolicyForm', 'rules'], settings.rules);
      } catch (_error: unknown) {
        // Silent fail - settings will use defaults
      } finally {
        update({ betaPolicyLoading: false });
      }
    }

    // ==================== OpenAI Fast/Flex Policy ====================

    

    

    function openaiFastPolicyActionSummary(
      action: OpenAIFastPolicyRule["action"],
    ) {
      return t(`admin.settings.openaiFastPolicy.summaryAction.${action}`);
    }

    function hasOpenAIFastPolicyTargetModels(rule: OpenAIFastPolicyRule) {
      return Boolean(rule.model_whitelist?.some((pattern) => pattern.trim() !== ""));
    }

    

    function addOpenAIFastPolicyRule() {
      pushPath(['openaiFastPolicyForm', 'rules'], {
        service_tier: "priority",
        action: "filter",
        scope: "all",
        user_ids: [],
        error_message: "",
        model_whitelist: [],
        fallback_action: "pass",
        fallback_error_message: "",
      });
    }

    function removeOpenAIFastPolicyRule(index: number) {
      removeIndexPath(['openaiFastPolicyForm', 'rules'], index);
    }

    function addOpenAIFastPolicyModelPattern(rule: OpenAIFastPolicyRule) {
      if (!rule.model_whitelist) rule.model_whitelist = [];
      rule.model_whitelist.push("");
      update({ openaiFastPolicyForm: { ...stateRef.current.openaiFastPolicyForm, rules: [...stateRef.current.openaiFastPolicyForm.rules] } });
    }

    function removeOpenAIFastPolicyModelPattern(rule: OpenAIFastPolicyRule, idx: number) {
      rule.model_whitelist?.splice(idx, 1);
      update({ openaiFastPolicyForm: { ...stateRef.current.openaiFastPolicyForm, rules: [...stateRef.current.openaiFastPolicyForm.rules] } });
    }

    async function saveBetaPolicySettings() {
      update({ betaPolicySaving: true });
      try {
        // Clean up empty patterns before saving
        const cleanedRules = stateRef.current.betaPolicyForm.rules.map((rule) => {
          const whitelist = rule.model_whitelist?.filter((p) => p.trim() !== "");
          const hasWhitelist = whitelist && whitelist.length > 0;
          return {
            beta_token: rule.beta_token,
            action: rule.action,
            scope: rule.scope,
            error_message: rule.error_message,
            model_whitelist: hasWhitelist ? whitelist : undefined,
            fallback_action: hasWhitelist
              ? rule.fallback_action || "pass"
              : undefined,
            fallback_error_message:
              hasWhitelist && rule.fallback_action === "block"
                ? rule.fallback_error_message
                : undefined,
          };
        });
        const updated = await adminAPI.settings.updateBetaPolicySettings({
          rules: cleanedRules,
        });
        updatePath(['betaPolicyForm', 'rules'], updated.rules);
        appStore.showSuccess(t("admin.settings.betaPolicy.saved"));
      } catch (error: unknown) {
        appStore.showError(
          extractApiErrorMessage(error, t("admin.settings.betaPolicy.saveFailed")),
        );
      } finally {
        update({ betaPolicySaving: false });
      }
    }

    // ==================== Provider Management ====================

    

    function isPaymentTypeEnabled(type: string): boolean {
      return stateRef.current.form.payment_enabled_types.includes(type);
    }

    

    function togglePaymentType(type: string) {
      if (stateRef.current.form.payment_enabled_types.includes(type)) {
        updatePath(['form', 'payment_enabled_types'], stateRef.current.form.payment_enabled_types.filter(
          (t) => t !== type,
        ));
        // Keep the cascade in the draft: provider instances matching this type
        // are disabled only when settings are saved.
        update({ providers: stateRef.current.providers.map((provider) =>
          provider.provider_key === type && provider.enabled
            ? { ...provider, enabled: false }
            : provider,
        ) });
      } else {
        updatePath(['form', 'payment_enabled_types'], [...stateRef.current.form.payment_enabled_types, type]);
      }
    }

    
    
    
    
    
    
    
    
    const providerDialogRef = useRef<any>(null);
    const bindProviderDialogRef = (el: any) => { providerDialogRef.current = el };

    

    

    

    

    

    function getProviderVisibleMethods(
      provider: ProviderEnablementCandidate,
    ): Array<"alipay" | "wxpay"> {
      if (!provider.enabled) {
        return [];
      }

      const supportedTypes = Array.isArray(provider.supported_types)
        ? provider.supported_types
        : [];
      const methods = new Set<"alipay" | "wxpay">();
      const addMethod = (type: string) => {
        const method = normalizeVisibleMethod(type);
        if (method === "alipay" || method === "wxpay") {
          methods.add(method);
        }
      };

      if (provider.provider_key === "alipay") {
        if (supportedTypes.length === 0) {
          methods.add("alipay");
        } else {
          supportedTypes.forEach((type) => {
            if (normalizeVisibleMethod(type) === "alipay") {
              methods.add("alipay");
            }
          });
        }
      } else if (provider.provider_key === "wxpay") {
        if (supportedTypes.length === 0) {
          methods.add("wxpay");
        } else {
          supportedTypes.forEach((type) => {
            if (normalizeVisibleMethod(type) === "wxpay") {
              methods.add("wxpay");
            }
          });
        }
      } else if (provider.provider_key === "easypay") {
        supportedTypes.forEach(addMethod);
      }

      return Array.from(methods);
    }

    function findProviderEnablementConflict(
      candidate: ProviderEnablementCandidate,
    ): { method: "alipay" | "wxpay"; conflicting: ProviderInstance } | null {
      const claimedMethods = getProviderVisibleMethods(candidate);
      if (claimedMethods.length === 0) {
        return null;
      }

      for (const other of stateRef.current.providers) {
        if (other.id === candidate.id || !other.enabled) {
          continue;
        }

        const otherMethods = getProviderVisibleMethods(other);
        const matchedMethod = claimedMethods.find((method) =>
          otherMethods.includes(method),
        );
        if (matchedMethod) {
          return {
            method: matchedMethod,
            conflicting: other,
          };
        }
      }

      return null;
    }

    function showProviderEnablementConflict(
      conflict: { method: "alipay" | "wxpay"; conflicting: ProviderInstance },
    ) {
      appStore.showError(
        t("admin.settings.payment.enableConflict", {
          method: t(`payment.methods.${conflict.method}`),
          provider: conflict.conflicting.name,
        }),
      );
    }

    async function loadProviders() {
      update({ providersLoading: true });
      try {
        const res = await adminAPI.payment.getProviders();
        // Normalize supported_types: backend returns null when the list is empty
        // (Go nil slice → JSON null). Without this, ProviderCard's isSelected()
        // throws TypeError on null.includes(), causing the card to vanish.
        const normalized = (res.data || []).map((p) => ({
          ...p,
          supported_types: Array.isArray(p.supported_types)
            ? [...p.supported_types]
            : [],
        }));
        update({ providers: normalized });
        update({ providersBaseline: (res.data || []).map((p) => ({
          ...p,
          supported_types: Array.isArray(p.supported_types)
            ? [...p.supported_types]
            : [],
        })) });
      } catch (err: unknown) {
        appStore.showError(extractI18nErrorMessage(err, t, "payment.errors", t("common.error")));
      } finally {
        update({ providersLoading: false });
      }
    }

    function openCreateProvider() {
      update({ editingProvider: null });
      providerDialogRef.current?.reset(
        enabledProviderKeyOptions[0]?.value || "easypay",
      );
      update({ showProviderDialog: true });
    }

    function openEditProvider(provider: ProviderInstance) {
      update({ editingProvider: provider });
      providerDialogRef.current?.loadProvider(provider);
      update({ showProviderDialog: true });
    }

    async function handleSaveProvider(payload: Partial<ProviderInstance>) {
      update({ providerSaving: true });
      try {
        const candidate: ProviderEnablementCandidate = {
          id: stateRef.current.editingProvider?.id ?? 0,
          provider_key:
            payload.provider_key ?? stateRef.current.editingProvider?.provider_key ?? "",
          supported_types:
            payload.supported_types ?? stateRef.current.editingProvider?.supported_types ?? [],
          enabled: payload.enabled ?? stateRef.current.editingProvider?.enabled ?? false,
          name: payload.name ?? stateRef.current.editingProvider?.name ?? "",
        };
        const conflict = findProviderEnablementConflict(candidate);
        if (conflict) {
          showProviderEnablementConflict(conflict);
          return;
        }

        if (stateRef.current.editingProvider) {
          await adminAPI.payment.updateProvider(stateRef.current.editingProvider.id, payload);
        } else {
          await adminAPI.payment.createProvider(payload);
        }
        update({ showProviderDialog: false });
        // Reload full list (API returns decrypted/formatted data with correct sort order)
        await loadProviders();
      } catch (err: unknown) {
        appStore.showError(extractI18nErrorMessage(err, t, "payment.errors", t("common.error")));
      } finally {
        update({ providerSaving: false });
      }
    }

    function findCurrentDraftProvider(provider: ProviderInstance): ProviderInstance {
      return stateRef.current.providers.find((item) => item.id === provider.id) ?? provider;
    }

    function handleToggleField(
      provider: ProviderInstance,
      field: "enabled" | "refund_enabled" | "allow_user_refund",
    ) {
      const current = findCurrentDraftProvider(provider);
      let newValue: boolean;
      if (field === "enabled") newValue = !current.enabled;
      else if (field === "refund_enabled") newValue = !current.refund_enabled;
      else newValue = !current.allow_user_refund;

      if (field === "enabled" && newValue) {
        const conflict = findProviderEnablementConflict({
          id: current.id,
          provider_key: current.provider_key,
          supported_types: Array.isArray(current.supported_types)
            ? current.supported_types
            : [],
          enabled: true,
          name: current.name,
        });
        if (conflict) {
          showProviderEnablementConflict(conflict);
          return;
        }
      }

      // Draft-only: provider switches commit with the page's Save Settings action.
      update({ providers: stateRef.current.providers.map((item) => {
        if (item.id !== current.id) return item;
        const next: ProviderInstance = { ...item, [field]: newValue };
        // Cascade: turning off refund_enabled also turns off allow_user_refund
        if (field === "refund_enabled" && !newValue) {
          next.allow_user_refund = false;
        }
        return next;
      }) });
    }

    function handleToggleType(provider: ProviderInstance, type: string) {
      const current = findCurrentDraftProvider(provider);
      const currentTypes = Array.isArray(current.supported_types)
        ? current.supported_types
        : [];
      const updated = currentTypes.includes(type)
        ? currentTypes.filter((t) => t !== type)
        : [...currentTypes, type];
      const conflict = findProviderEnablementConflict({
        id: current.id,
        provider_key: current.provider_key,
        supported_types: updated,
        enabled: current.enabled,
        name: current.name,
      });
      if (conflict) {
        showProviderEnablementConflict(conflict);
        return;
      }
      update({ providers: stateRef.current.providers.map((item) =>
        item.id === current.id ? { ...item, supported_types: [...updated] } : item,
      ) });
    }

    function confirmDeleteProvider(provider: ProviderInstance) {
      update({ deletingProviderId: provider.id });
      update({ showDeleteProviderDialog: true });
    }

    function handleReorderProviders(
      updates: { id: number; sort_order: number }[],
    ) {
      const sortOrderById = new Map(updates.map((item) => [item.id, item.sort_order]));
      const next = stateRef.current.providers.map((provider) => ({
        ...provider,
        sort_order: sortOrderById.get(provider.id) ?? provider.sort_order,
      }));
      next.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      update({ providers: next });
    }

    function collectProviderUpdateRequests(): Array<{
      id: number;
      payload: Partial<ProviderInstance>;
    }> {
      const requests: Array<{ id: number; payload: Partial<ProviderInstance> }> = [];
      for (const draft of stateRef.current.providers) {
        const saved = stateRef.current.providersBaseline.find((item) => item.id === draft.id);
        if (!saved) continue;
        const payload: Partial<ProviderInstance> = {};
        if (!!saved.enabled !== !!draft.enabled) payload.enabled = !!draft.enabled;
        if (!!saved.refund_enabled !== !!draft.refund_enabled) {
          payload.refund_enabled = !!draft.refund_enabled;
        }
        if (!!saved.allow_user_refund !== !!draft.allow_user_refund) {
          payload.allow_user_refund = !!draft.allow_user_refund;
        }
        if (
          JSON.stringify(saved.supported_types ?? []) !==
          JSON.stringify(draft.supported_types ?? [])
        ) {
          payload.supported_types = Array.isArray(draft.supported_types)
            ? [...draft.supported_types]
            : [];
        }
        if ((saved.sort_order ?? 0) !== (draft.sort_order ?? 0)) {
          payload.sort_order = draft.sort_order;
        }
        if (Object.keys(payload).length > 0) {
          requests.push({ id: draft.id, payload });
        }
      }
      return requests;
    }

    async function handleDeleteProvider() {
      if (!stateRef.current.deletingProviderId) return;
      try {
        await adminAPI.payment.deleteProvider(stateRef.current.deletingProviderId);
        update({ deletingProviderId: null });
        appStore.showSuccess(t("common.deleted"));
        update({ showDeleteProviderDialog: false });
        loadProviders();
      } catch (err: unknown) {
        appStore.showError(extractI18nErrorMessage(err, t, "payment.errors", t("common.error")));
      }
    }

    

    // =========================
    // Affiliate (邀请返利) 专属用户管理
    // =========================

    

    // `rate` is typed as string|number because the controlled <input type="number">
    // may hold either the raw string or a parsed number. We keep both shapes and
    // normalize at read time.

    

    

    // affiliateConfirmDialog drives the project-standard <ConfirmDialog>. We can't
    // `await` the user's response from the dialog component, so the confirm action
    // runs from the @confirm callback once the user clicks the dialog's confirm
    // button.
    

    function openAffiliateConfirm(
      title: string,
      message: string,
      confirmText: string,
      fn: () => Promise<unknown>,
    ) {
      updatePath(['affiliateConfirmDialog', 'title'], title);
      updatePath(['affiliateConfirmDialog', 'message'], message);
      updatePath(['affiliateConfirmDialog', 'confirmText'], confirmText);
      updatePath(['affiliateConfirmDialog', 'pending'], fn);
      updatePath(['affiliateConfirmDialog', 'show'], true);
    }

    async function handleAffiliateConfirm() {
      const fn = stateRef.current.affiliateConfirmDialog.pending;
      updatePath(['affiliateConfirmDialog', 'show'], false);
      updatePath(['affiliateConfirmDialog', 'pending'], null);
      if (!fn) return;
      try {
        await fn();
        appStore.showSuccess(t("common.saved"));
        await loadAffiliateUsers();
      } catch (err) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
      }
    }

    function cancelAffiliateConfirm() {
      updatePath(['affiliateConfirmDialog', 'show'], false);
      updatePath(['affiliateConfirmDialog', 'pending'], null);
    }

    // debounceTimer wires a single timer slot to a callback with a delay,
    // canceling any pending invocation. Used for type-as-you-go search inputs.
    function debounceTimer(slot: { searchTimer: number | null }, delayMs: number, run: () => void) {
      if (slot.searchTimer != null) window.clearTimeout(slot.searchTimer);
      slot.searchTimer = window.setTimeout(run, delayMs);
    }

    // parseRebateRate validates 0-100 numeric input. Returns the parsed number on
    // success, null when the field is empty (caller decides empty semantics), or
    // undefined on invalid input (after surfacing a toast).
    //
    // Accepts unknown because the controlled <input type="number"> may store a
    // number (e.g. typing "30" lands a `30: number` in state, not a `"30": string`).
    // String("") and (30).trim() would crash, so we normalize here instead of
    // forcing every caller to remember.
    function parseRebateRate(raw: unknown): number | null | undefined {
      const s = String(raw ?? "").trim();
      if (s === "") return null;
      const parsed = Number(s);
      if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
        appStore.showError(t("admin.settings.features.affiliate.modal.errorBadRate"));
        return undefined;
      }
      return parsed;
    }

    async function loadAffiliateUsers() {
      updatePath(['affiliateState', 'loading'], true);
      try {
        const res = await affiliatesAPI.listUsers({
          page: stateRef.current.affiliateState.page,
          page_size: stateRef.current.affiliateState.pageSize,
          search: stateRef.current.affiliateState.search,
        });
        updatePath(['affiliateState', 'entries'], res.items ?? []);
        updatePath(['affiliateState', 'total'], res.total ?? 0);
        // Drop selections that are no longer visible.
        const visibleIds = new Set(stateRef.current.affiliateState.entries.map((e) => e.user_id));
        updatePath(['affiliateState', 'selected'], stateRef.current.affiliateState.selected.filter((id) => visibleIds.has(id)));
      } catch (err) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
      } finally {
        updatePath(['affiliateState', 'loading'], false);
      }
    }

    function onAffiliateSearchInput() {
      debounceTimer(stateRef.current.affiliateState, 300, () => {
        updatePath(['affiliateState', 'page'], 1);
        loadAffiliateUsers();
      });
    }

    function changeAffiliatePage(page: number) {
      if (page < 1) return;
      updatePath(['affiliateState', 'page'], page);
      loadAffiliateUsers();
    }

    function toggleAffiliateSelectAll(e: ChangeEvent<HTMLInputElement>) {
      const checked = (e.target as HTMLInputElement).checked;
      updatePath(['affiliateState', 'selected'], checked ? stateRef.current.affiliateState.entries.map((entry) => entry.user_id) : []);
    }

    function toggleAffiliateSelect(userId: number) {
      const idx = stateRef.current.affiliateState.selected.indexOf(userId);
      if (idx >= 0) removeIndexPath(['affiliateState', 'selected'], idx);
      else pushPath(['affiliateState', 'selected'], userId);
    }

    // openAffiliateModal opens the add/edit modal, prefilling fields from the
    // edited entry when present and resetting them otherwise.
    function openAffiliateModal(entry: AffiliateAdminEntry | null) {
      updatePath(['affiliateModal', 'open'], true);
      updatePath(['affiliateModal', 'mode'], entry ? "edit" : "add");
      updatePath(['affiliateModal', 'userQuery'], "");
      updatePath(['affiliateModal', 'userResults'], []);
      updatePath(['affiliateModal', 'selectedUser'], null);
      updatePath(['affiliateModal', 'editingEntry'], entry);
      updatePath(['affiliateModal', 'code'], entry?.aff_code_custom ? entry.aff_code : "");
      updatePath(['affiliateModal', 'rate'], entry?.aff_rebate_rate_percent != null ? String(entry.aff_rebate_rate_percent) : "");
    }

    function closeAffiliateModal() {
      updatePath(['affiliateModal', 'open'], false);
      if (stateRef.current.affiliateModal.searchTimer != null) {
        window.clearTimeout(stateRef.current.affiliateModal.searchTimer);
        updatePath(['affiliateModal', 'searchTimer'], null);
      }
    }

    function onAffiliateUserSearchInput(query = stateRef.current.affiliateModal.userQuery) {
      const q = query.trim();
      if (!q) {
        updatePath(['affiliateModal', 'userResults'], []);
        return;
      }
      debounceTimer(stateRef.current.affiliateModal, 300, async () => {
        try {
          updatePath(['affiliateModal', 'userResults'], await affiliatesAPI.lookupUsers(q));
        } catch (err) {
          appStore.showError(extractApiErrorMessage(err, t("common.error")));
        }
      });
    }

    // selectAffiliateUser picks a user from the dropdown and collapses the search
    // UI. Clearing the result list also clears the visual dropdown.
    function selectAffiliateUser(user: AffiliateSimpleUser) {
      updatePath(['affiliateModal', 'selectedUser'], user);
      updatePath(['affiliateModal', 'userQuery'], "");
      updatePath(['affiliateModal', 'userResults'], []);
    }

    function clearSelectedAffiliateUser() {
      updatePath(['affiliateModal', 'selectedUser'], null);
    }

    // affiliateModalCanSubmit guards the Save button: must have a user picked AND
    // produce at least one field change. Without this the admin could "save" an
    // empty payload that silently does nothing — the user reported exactly that
    // confusion.
    

    async function submitAffiliateModal() {
      const modalSnapshot = stateRef.current.affiliateModal;
      let modalCanSubmit = true;
      if (modalSnapshot.mode === "add") { if (!modalSnapshot.selectedUser) modalCanSubmit = false; }
      else if (!modalSnapshot.editingEntry) modalCanSubmit = false;
      if (modalCanSubmit) {
        const codeFilled = modalSnapshot.code.trim() !== "";
        const rateFilled = String(modalSnapshot.rate ?? "").trim() !== "";
        if (!(codeFilled || rateFilled)) modalCanSubmit = modalSnapshot.mode === "edit" && modalSnapshot.editingEntry?.aff_rebate_rate_percent != null;
      }
      if (!modalCanSubmit) {
        appStore.showError(t("admin.settings.features.affiliate.modal.errorEmpty"));
        return;
      }

      let userId: number;
      if (stateRef.current.affiliateModal.mode === "add") {
        userId = stateRef.current.affiliateModal.selectedUser!.id;
      } else {
        userId = stateRef.current.affiliateModal.editingEntry!.user_id;
      }

      const payload: Parameters<typeof affiliatesAPI.updateUserSettings>[1] = {};
      const codeRaw = stateRef.current.affiliateModal.code.trim();
      if (codeRaw) payload.aff_code = codeRaw.toUpperCase();

      const rateInput = parseRebateRate(stateRef.current.affiliateModal.rate);
      if (rateInput === undefined) return; // toast already shown
      if (rateInput === null) {
        if (stateRef.current.affiliateModal.mode === "edit" && stateRef.current.affiliateModal.editingEntry?.aff_rebate_rate_percent != null) {
          payload.clear_rebate_rate = true;
        }
      } else {
        payload.aff_rebate_rate_percent = rateInput;
      }

      updatePath(['affiliateModal', 'saving'], true);
      try {
        await affiliatesAPI.updateUserSettings(userId, payload);
        appStore.showSuccess(t("common.saved"));
        closeAffiliateModal();
        updatePath(['affiliateState', 'page'], 1);
        await loadAffiliateUsers();
      } catch (err) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
      } finally {
        updatePath(['affiliateModal', 'saving'], false);
      }
    }

    // askResetAffiliateUser prompts via the project ConfirmDialog, then on confirm
    // calls the backend "reset all" endpoint that clears both the exclusive rate
    // AND regenerates the invite code as a system random one.
    function askResetAffiliateUser(entry: AffiliateAdminEntry) {
      openAffiliateConfirm(
        t("admin.settings.features.affiliate.customUsers.resetTitle"),
        t("admin.settings.features.affiliate.customUsers.resetMessage", {
          email: entry.email || `#${entry.user_id}`,
        }),
        t("common.delete"),
        () => affiliatesAPI.clearUserSettings(entry.user_id),
      );
    }

    function openAffiliateBatchModal() {
      if (stateRef.current.affiliateState.selected.length === 0) return;
      updatePath(['affiliateBatchModal', 'open'], true);
      updatePath(['affiliateBatchModal', 'rate'], "");
    }

    async function submitAffiliateBatchModal() {
      const rateInput = parseRebateRate(stateRef.current.affiliateBatchModal.rate);
      if (rateInput === undefined) return;
      const userIDs = [...stateRef.current.affiliateState.selected];
      const payload: Parameters<typeof affiliatesAPI.batchSetRate>[0] =
        rateInput === null
          ? { user_ids: userIDs, clear: true }
          : { user_ids: userIDs, aff_rebate_rate_percent: rateInput };

      updatePath(['affiliateBatchModal', 'saving'], true);
      try {
        await affiliatesAPI.batchSetRate(payload);
        appStore.showSuccess(t("common.saved"));
        updatePath(['affiliateBatchModal', 'open'], false);
        updatePath(['affiliateState', 'selected'], []);
        await loadAffiliateUsers();
      } catch (err) {
        appStore.showError(extractApiErrorMessage(err, t("common.error")));
      } finally {
        updatePath(['affiliateBatchModal', 'saving'], false);
      }
    }

    // Enabling the affiliate panel loads its independent user settings once.
    function handleAffiliateEnabledChange(enabled: boolean) {
      const wasEnabled = stateRef.current.form.affiliate_enabled;
      updatePath(['form', 'affiliate_enabled'], enabled);
      if (enabled && !wasEnabled) void loadAffiliateUsers();
    }

    // bypass_registration 与身份同步三开关仅在 internal_only 模式下生效。切换 policy 到其它值时，
    // 立即把相关字段重置为 false，避免保存请求里残留旧值。后端 admin handler 与
    // 配置加载层都有 coerce 兜底，这里是 UX 层的同步而非安全防线。
    

  const catalogLayoutOptions = (() => [
      { value: 'card', label: t('admin.settings.features.catalogLayout.card') },
      { value: 'list', label: t('admin.settings.features.catalogLayout.list') },
      { value: 'both', label: t('admin.settings.features.catalogLayout.both') },
    ])()
  const codexTimezoneOptions = (() => [
      { label: t("admin.settings.gatewayForwarding.openaiCodexEnvironmentTimezoneNone"), value: "" },
      ...getTimezoneOptions(),
    ])()
  const codexEgressCountryOptions = (() => [
      { label: t("admin.settings.gatewayForwarding.openaiCodexEgressCountryNone"), value: "" },
      ...getCountryOptions(locale),
    ])()
  const codexResidencyOptions = (() => [
      { label: t("admin.settings.gatewayForwarding.codexResidencyOff"), value: "off" },
      { label: t("admin.settings.gatewayForwarding.codexResidencyUS"), value: "us" },
    ])()
  const paymentGuideHref = (() =>
      locale.startsWith("zh")
        ? "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT_CN.md"
        : "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT.md")()
  const paymentMethodsHref = (() =>
      locale.startsWith("zh")
        ? "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT_CN.md#支持的支付方式"
        : "https://github.com/luckykuang/sub2api-plus/blob/main/docs/PAYMENT.md#supported-payment-methods")()
  const claudeOAuthSystemPromptPresetOptions = (() => [
      {
        value: "billing",
        label: t("admin.settings.gatewayForwarding.systemBlockPresetBilling"),
      },
      {
        value: "system",
        label: t("admin.settings.gatewayForwarding.systemBlockPresetIdentity"),
      },
      {
        value: "expansion",
        label: t("admin.settings.gatewayForwarding.systemBlockPresetExpansion"),
      },
      {
        value: "custom",
        label: t("admin.settings.gatewayForwarding.systemBlockPresetCustom"),
      },
    ])()
  const claudeOAuthSystemPromptBlockTypeOptions = (() => [
      {
        value: "text",
        label: t("admin.settings.gatewayForwarding.systemBlockTypeText"),
      },
    ])()
  const claudeOAuthSystemPromptCacheTTLOptions = (() => [
      { value: "5m", label: t("admin.settings.gatewayForwarding.cacheTTL5m") },
      { value: "1h", label: t("admin.settings.gatewayForwarding.cacheTTL1h") },
    ])()
  const showChannelMonitorProbeTimeouts = (() => stateRef.current.form.channel_monitor_enabled && (
      stateRef.current.form.channel_monitor_mode === 'v1' ||
      (stateRef.current.form.channel_monitor_mode === 'v3' && stateRef.current.form.channel_monitor_v1_enabled)
    ))()
  const riskControlAllowlistedUserIds: number[] = (() => Array.from(new Set(
        stateRef.current.form.cyber_policy_user_allowlist
          .split(/[,\s]+/)
          .map(Number)
          .filter((id) => Number.isSafeInteger(id) && id > 0),
      )))()
  const setRiskControlAllowlistedUserIds = (ids: number[]) => {
        updatePath(['form', 'cyber_policy_user_allowlist'], ids.join(","));
      }
  const captchaMasterEnabled = (() =>
        stateRef.current.form.turnstile_enabled ||
        stateRef.current.form.tencent_captcha_enabled ||
        stateRef.current.form.aliyun_captcha_enabled)()
  const setCaptchaMasterEnabled = (enabled: boolean) =>
        applyCaptchaSelection(enabled ? stateRef.current.captchaProviderSelection : null)
  const tencentCaptchaLinks = (() =>
      stateRef.current.form.tencent_captcha_region === "intl"
        ? {
            console: "https://console.tencentcloud.com/captcha/graphical",
            cloudKeys: "https://console.tencentcloud.com/cam/capi",
            webDocs: "https://www.tencentcloud.com/document/product/1159/49680",
          }
        : {
            console: "https://console.cloud.tencent.com/captcha",
            cloudKeys: "https://console.cloud.tencent.com/cam/capi",
            webDocs: "https://cloud.tencent.com/document/product/1110/36841",
          })()
  const openAIAdvancedSchedulerWeightFields: Array<{
        key: OpenAIAdvancedSchedulerOverrideKey;
        label: string;
        placeholder: string;
      }> = (() => {
      const placeholder = (
        effectiveKey: OpenAIAdvancedSchedulerEffectiveKey,
        fallbackValue: string,
      ) => {
        const effectiveValue = String(
          (stateRef.current.form as Record<string, unknown>)[effectiveKey] ?? "",
        ).trim();
        return t("admin.settings.openaiExperimentalScheduler.defaultPlaceholder", {
          value: effectiveValue || fallbackValue,
        });
      };

      return [
        {
          key: "openai_advanced_scheduler_lb_top_k",
          label: t("admin.settings.openaiExperimentalScheduler.topKLabel"),
          placeholder: placeholder("openai_advanced_scheduler_effective_lb_top_k", "7"),
        },
        {
          key: "openai_advanced_scheduler_weight_priority",
          label: t("admin.settings.openaiExperimentalScheduler.priorityWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_priority", "1"),
        },
        {
          key: "openai_advanced_scheduler_weight_load",
          label: t("admin.settings.openaiExperimentalScheduler.loadWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_load", "1"),
        },
        {
          key: "openai_advanced_scheduler_weight_queue",
          label: t("admin.settings.openaiExperimentalScheduler.queueWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_queue", "0.7"),
        },
        {
          key: "openai_advanced_scheduler_weight_error_rate",
          label: t("admin.settings.openaiExperimentalScheduler.errorRateWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_error_rate", "0.8"),
        },
        {
          key: "openai_advanced_scheduler_weight_ttft",
          label: t("admin.settings.openaiExperimentalScheduler.ttftWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_ttft", "0.5"),
        },
        {
          key: "openai_advanced_scheduler_weight_reset",
          label: t("admin.settings.openaiExperimentalScheduler.resetWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_reset", "0"),
        },
        {
          key: "openai_advanced_scheduler_weight_quota_headroom",
          label: t("admin.settings.openaiExperimentalScheduler.quotaHeadroomWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_quota_headroom", "0"),
        },
        {
          key: "openai_advanced_scheduler_weight_upstream_cost",
          label: t("admin.settings.openaiExperimentalScheduler.upstreamCostWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_upstream_cost", "0"),
        },
        {
          key: "openai_advanced_scheduler_weight_previous_response",
          label: t("admin.settings.openaiExperimentalScheduler.previousResponseWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_previous_response", "5"),
        },
        {
          key: "openai_advanced_scheduler_weight_session_sticky",
          label: t("admin.settings.openaiExperimentalScheduler.sessionStickyWeight"),
          placeholder: placeholder("openai_advanced_scheduler_effective_weight_session_sticky", "3"),
        },
      ];
    })()
  const authSourceDefaultsMeta = (() => [
      {
        source: "email" as AuthSourceType,
        title: t("admin.settings.authSourceDefaults.sources.email.title"),
        description: t("admin.settings.authSourceDefaults.sources.email.description"),
      },
      {
        source: "linuxdo" as AuthSourceType,
        title: t("admin.settings.authSourceDefaults.sources.linuxdo.title"),
        description: t("admin.settings.authSourceDefaults.sources.linuxdo.description"),
      },
      {
        source: "oidc" as AuthSourceType,
        title: t("admin.settings.authSourceDefaults.sources.oidc.title"),
        description: t("admin.settings.authSourceDefaults.sources.oidc.description"),
      },
      {
        source: "wechat" as AuthSourceType,
        title: t("admin.settings.authSourceDefaults.sources.wechat.title"),
        description: t("admin.settings.authSourceDefaults.sources.wechat.description"),
      },
      {
        source: "github" as AuthSourceType,
        title: "GitHub",
        description: localText(
          "通过 GitHub 已验证邮箱首次注册或首次绑定时应用。",
          "Applied on first signup or first bind through a verified GitHub email.",
        ),
      },
      {
        source: "google" as AuthSourceType,
        title: "Google",
        description: localText(
          "通过 Google 已验证邮箱首次注册或首次绑定时应用。",
          "Applied on first signup or first bind through a verified Google email.",
        ),
      },
      {
        source: "dingtalk" as AuthSourceType,
        title: t("auth.dingtalkProviderName"),
        description: localText(
          "通过钉钉首次注册或首次绑定时应用。",
          "Applied on first signup or first bind through DingTalk.",
        ),
      },
    ])()
  const defaultSubscriptionGroupOptions: DefaultSubscriptionGroupOption[] = (() =>
      stateRef.current.subscriptionGroups.map((group) => ({
        value: group.id,
        label: group.name,
        description: group.description ?? undefined,
        platform: group.platform,
        subscriptionType: group.subscription_type,
        rate: group.rate_multiplier,
      })))()
  const linuxdoRedirectUrlSuggestion = (() => {
      return buildApiCallbackUrl("/auth/oauth/linuxdo/callback");
    })()
  const githubOAuthRedirectUrlSuggestion = (() => {
      return buildApiCallbackUrl("/auth/oauth/github/callback");
    })()
  const googleOAuthRedirectUrlSuggestion = (() => {
      return buildApiCallbackUrl("/auth/oauth/google/callback");
    })()
  const wechatRedirectUrlSuggestion = (() => {
      return buildApiCallbackUrl("/auth/oauth/wechat/callback");
    })()
  const oidcRedirectUrlSuggestion = (() => {
      return buildApiCallbackUrl("/auth/oauth/oidc/callback");
    })()
  const codexFingerprintNoRequired = (() => !stateRef.current.codexFingerprintRows.some((r) => r.required))()
  const codexVersionSourceLabel = (() => {
      const source = stateRef.current.form.openai_codex_client_version_source;
      if (source === "override") {
        return t("admin.settings.gatewayForwarding.openaiCodexVersionSourceOverride");
      }
      return t("admin.settings.gatewayForwarding.openaiCodexVersionSourceCompiled");
    })()
  const codexEffectiveVersionLabel = (() => {
      const version = stateRef.current.form.openai_codex_client_version_effective?.trim();
      if (!version) return "";
      return t("admin.settings.gatewayForwarding.openaiCodexVersionEffective", {
        version,
        source: codexVersionSourceLabel,
      });
    })()
  const siteBillingMode: SiteBillingMode = (() => resolveSiteBillingMode(stateRef.current.form))()
  const setSiteBillingMode = (mode: SiteBillingMode) => {
        update({ form: { ...stateRef.current.form, ...billingModeToSettings(mode) } });
      }
  const siteBillingModeOptions: SelectOption[] = (() =>
      SITE_BILLING_MODES.map((mode) => ({
        value: mode,
        label: t(`admin.settings.features.siteBillingMode.options.${SITE_BILLING_MODE_I18N_KEYS[mode]}`),
      })))()
  const siteBillingModeHint = (() =>
      t(`admin.settings.features.siteBillingMode.hints.${SITE_BILLING_MODE_I18N_KEYS[siteBillingMode]}`))()
  const betaPolicyActionOptions = (() => [
      { value: "pass", label: t("admin.settings.betaPolicy.actionPass") },
      { value: "filter", label: t("admin.settings.betaPolicy.actionFilter") },
      { value: "block", label: t("admin.settings.betaPolicy.actionBlock") },
    ])()
  const betaPolicyScopeOptions = (() => [
      { value: "all", label: t("admin.settings.betaPolicy.scopeAll") },
      { value: "oauth", label: t("admin.settings.betaPolicy.scopeOAuth") },
      { value: "apikey", label: t("admin.settings.betaPolicy.scopeAPIKey") },
      { value: "bedrock", label: t("admin.settings.betaPolicy.scopeBedrock") },
    ])()
  const openaiFastPolicyTierOptions = (() => [
      { value: "all", label: t("admin.settings.openaiFastPolicy.tierAll") },
      {
        value: "priority",
        label: t("admin.settings.openaiFastPolicy.tierPriority"),
      },
      {
        value: "ultrafast",
        label: t("admin.settings.openaiFastPolicy.tierUltrafast"),
      },
      { value: "flex", label: t("admin.settings.openaiFastPolicy.tierFlex") },
      { value: "missing", label: t("admin.settings.openaiFastPolicy.tierMissing") },
    ])()
  const openaiFastPolicyActionOptions = (() => [
      { value: "pass", label: t("admin.settings.openaiFastPolicy.actionPass") },
      { value: "filter", label: t("admin.settings.openaiFastPolicy.actionFilter") },
      {
        value: "force_priority",
        label: t("admin.settings.openaiFastPolicy.actionForcePriority"),
      },
      { value: "block", label: t("admin.settings.openaiFastPolicy.actionBlock") },
    ])()
  const openaiFastPolicyScopeOptions = (() => [
      { value: "all", label: t("admin.settings.openaiFastPolicy.scopeAll") },
      { value: "oauth", label: t("admin.settings.openaiFastPolicy.scopeOAuth") },
      { value: "apikey", label: t("admin.settings.openaiFastPolicy.scopeAPIKey") },
      {
        value: "bedrock",
        label: t("admin.settings.openaiFastPolicy.scopeBedrock"),
      },
    ])()
  const allPaymentTypes = (() => [
      { value: "easypay", label: t("payment.methods.easypay") },
      { value: "alipay", label: t("payment.methods.alipay") },
      { value: "wxpay", label: t("payment.methods.wxpay") },
      { value: "stripe", label: t("payment.methods.stripe") },
      { value: "airwallex", label: t("payment.methods.airwallex") },
    ])()
  const hasAnyPaymentTypeEnabled = (() => stateRef.current.form.payment_enabled_types.length > 0)()
  const providerKeyOptions = (() => [
      { value: "easypay", label: t("admin.settings.payment.providerEasypay") },
      { value: "alipay", label: t("admin.settings.payment.providerAlipay") },
      { value: "wxpay", label: t("admin.settings.payment.providerWxpay") },
      { value: "stripe", label: t("admin.settings.payment.providerStripe") },
      { value: "airwallex", label: t("admin.settings.payment.providerAirwallex") },
    ])()
  const enabledProviderKeyOptions = (() => {
      const enabled = stateRef.current.form.payment_enabled_types;
      return providerKeyOptions.filter((opt) => enabled.includes(opt.value));
    })()
  const loadBalanceOptions = (() => [
      {
        value: "round-robin",
        label: t("admin.settings.payment.strategyRoundRobin"),
      },
      {
        value: "least-amount",
        label: t("admin.settings.payment.strategyLeastAmount"),
      },
    ])()
  const cancelRateLimitUnitOptions = (() => [
      {
        value: "minute",
        label: t("admin.settings.payment.cancelRateLimitUnitMinute"),
      },
      { value: "hour", label: t("admin.settings.payment.cancelRateLimitUnitHour") },
      { value: "day", label: t("admin.settings.payment.cancelRateLimitUnitDay") },
    ])()
  const cancelRateLimitModeOptions = (() => [
      {
        value: "rolling",
        label: t("admin.settings.payment.cancelRateLimitWindowModeRolling"),
      },
      {
        value: "fixed",
        label: t("admin.settings.payment.cancelRateLimitWindowModeFixed"),
      },
    ])()
  const affiliateModalCanSubmit = (() => {
      if (stateRef.current.affiliateModal.mode === "add") {
        if (!stateRef.current.affiliateModal.selectedUser) return false;
      } else if (!stateRef.current.affiliateModal.editingEntry) {
        return false;
      }
      const codeFilled = stateRef.current.affiliateModal.code.trim() !== "";
      const rateFilled = String(stateRef.current.affiliateModal.rate ?? "").trim() !== "";
      if (codeFilled || rateFilled) return true;
      // Edit mode + empty rate input is a meaningful "clear" only if the user
      // currently has an exclusive rate to clear.
      return (
        stateRef.current.affiliateModal.mode === "edit" &&
        stateRef.current.affiliateModal.editingEntry?.aff_rebate_rate_percent != null
      );
    })()
  const watchPrevActiveTabScroll = useRef(state.activeTab)
  useEffect(() => {
    if (watchPrevActiveTabScroll.current === state.activeTab) return
    watchPrevActiveTabScroll.current = state.activeTab
    if (settingsBody.current) settingsBody.current.scrollTop = 0
  }, [state.activeTab])
  useEffect(() => {
    if (state.activeTab === 'identity') update({ identityTabVisited: true })
  }, [state.activeTab])
  const watchPrevDingtalkPolicy = useRef(state.form.dingtalk_connect_corp_restriction_policy)
  useEffect(() => {
    const policy = state.form.dingtalk_connect_corp_restriction_policy
    if (watchPrevDingtalkPolicy.current === policy) return
    watchPrevDingtalkPolicy.current = policy
    if (policy !== 'internal_only') {
      const currentForm = stateRef.current.form
      const patch: Record<string, unknown> = {}
      if (currentForm.dingtalk_connect_bypass_registration) patch.dingtalk_connect_bypass_registration = false
      if (currentForm.dingtalk_connect_sync_corp_email) patch.dingtalk_connect_sync_corp_email = false
      if (currentForm.dingtalk_connect_sync_display_name) patch.dingtalk_connect_sync_display_name = false
      if (currentForm.dingtalk_connect_sync_dept) patch.dingtalk_connect_sync_dept = false
      if (Object.keys(patch).length > 0) update({ form: { ...stateRef.current.form, ...patch } as any })
    }
  }, [state.form.dingtalk_connect_corp_restriction_policy])
  useEffect(() => {
    loadSettings();
    loadSubscriptionGroups();
    loadAdminApiKey();
    loadOllamaCloudUsageSettings();
    loadOverloadCooldownSettings();
    loadRateLimit429CooldownSettings();
    loadPanelRateLimitSettings();
    loadStreamTimeoutSettings();
    loadRectifierSettings();
    loadBetaPolicySettings();
    loadProviders();
  }, [])
  return { ...state, t, locale, stateRef, update, updatePath, updatePathWith, pushPath, removeIndexPath, popPath, deleteKeyPath, isZhLocale, tablePageSizeMin, tablePageSizeMax, tablePageSizeDefault, defaultClaudeCodeSystemPrompt, defaultClaudeCodeExpansionPrompt, defaultClaudeOAuthSystemPromptBlocks, appStore, settingsStepUp, adminSettingsStore, channelMonitorModes, channelMonitorProbeTimeoutMaxSeconds, localText, settingsBody, bindSettingsBody, outboundIdentitySettings, bindOutboundIdentitySettings, settingsTabs, settingsTabKeyboardActions, selectSettingsTab, focusSettingsTab, handleSettingsTabKeydown, defaultLoginAgreementDocuments, normalizeLoginAgreementDocumentId, loginAgreementRoutePath, nextClaudeOAuthSystemPromptBlockID, normalizeClaudeOAuthSystemPromptCacheTTL, detectClaudeOAuthSystemPromptPreset, normalizeClaudeOAuthSystemPromptBlockText, createClaudeOAuthSystemPromptBlock, createDefaultClaudeOAuthSystemPromptBlocks, parseClaudeOAuthSystemPromptCacheControl, parseClaudeOAuthSystemPromptBlocks, serializeClaudeOAuthSystemPromptBlocksToJSON, getClaudeOAuthPresetLabel, syncClaudeOAuthSystemPromptBlocksFormField, addClaudeOAuthSystemPromptBlock, toggleClaudeOAuthSystemPromptBlock, removeClaudeOAuthSystemPromptBlock, moveClaudeOAuthSystemPromptBlock, applyClaudeOAuthSystemPromptPreset, markClaudeOAuthSystemPromptBlockCustom, resetClaudeOAuthSystemPromptBlocks, schedulingThresholdPlatforms, platformQuotaRows, applyCaptchaSelection, selectCaptchaProvider, syncCaptchaProviderSelection, DEFAULT_WEB_SEARCH_QUOTA_LIMIT, openTestDialog, toggleProviderExpand, removeWebSearchProvider, addWebSearchProvider, formatSubscribedAt, parseSubscribedAt, quotaPercentage, resetWebSearchUsage, copyApiKey, testWebSearchProvider, loadWebSearchConfig, saveWebSearchConfig, registrationEmailSuffixWhitelistSeparatorKeys, removeRegistrationEmailSuffixWhitelistTag, addRegistrationEmailSuffixWhitelistTag, commitRegistrationEmailSuffixWhitelistDraft, handleRegistrationEmailSuffixWhitelistDraftInput, handleRegistrationEmailSuffixWhitelistDraftKeydown, handleRegistrationEmailSuffixWhitelistPaste, forwardedClientIpHeaderSeparatorKeys, forwardedClientIpHeaderTokenPattern, maxForwardedClientIpHeaders, normalizeForwardedClientIpHeader, normalizeForwardedClientIpHeaders, removeForwardedClientIpHeader, addForwardedClientIpHeader, showForwardedClientIpHeaderError, commitForwardedClientIpHeaderDraft, handleForwardedClientIpHeaderKeydown, handleForwardedClientIpHeaderPaste, addQuotaNotifyEmail, currentOrigin, buildApiCallbackUrl, setAndCopyLinuxdoRedirectUrl, setAndCopyEmailOAuthRedirectUrl, syncWeChatConnectMode, handleWeChatOpenEnabledChange, handleWeChatMPEnabledChange, handleWeChatMobileEnabledChange, setAndCopyWeChatRedirectUrl, setAndCopyOIDCRedirectUrl, addMenuItem, removeMenuItem, moveMenuItem, addEndpoint, removeEndpoint, addLoginAgreementDocument, removeLoginAgreementDocument, normalizeLoginAgreementDocumentsForSave, findDuplicateLoginAgreementDocumentId, formatTablePageSizeOptions, parseTablePageSizeOptionsInput, addCodexFingerprintRow, removeCodexFingerprintRow, parseCodexEntriesToRows, serializeCodexRowsToJSON, addCodexBlacklistRow, removeCodexBlacklistRow, addCodexWhitelistRow, removeCodexWhitelistRow, securitySwitchKeys, savedSecuritySwitchesRef, rememberSecuritySwitches, formatFrontendUrlAllowlist, parseFrontendUrlAllowlist, loadSettings, loadSubscriptionGroups, findNextAvailableSubscriptionGroup, addDefaultSubscription, removeDefaultSubscription, addAuthSourceDefaultSubscription, removeAuthSourceDefaultSubscription, findDuplicateDefaultSubscription, saveSettings, testSmtpConnection, sendTestEmail, loadAdminApiKey, createAdminApiKey, regenerateAdminApiKey, deleteAdminApiKey, copyNewKey, loadOllamaCloudUsageSettings, saveOllamaCloudUsageSettings, loadOverloadCooldownSettings, saveOverloadCooldownSettings, loadPanelRateLimitSettings, savePanelRateLimitSettings, loadRateLimit429CooldownSettings, saveRateLimit429CooldownSettings, loadStreamTimeoutSettings, saveStreamTimeoutSettings, loadRectifierSettings, saveRectifierSettings, betaDisplayNames, betaPresets, commonModelPatterns, getBetaDisplayName, applyBetaPreset, addQuickPattern, loadBetaPolicySettings, openaiFastPolicyActionSummary, hasOpenAIFastPolicyTargetModels, addOpenAIFastPolicyRule, removeOpenAIFastPolicyRule, addOpenAIFastPolicyModelPattern, removeOpenAIFastPolicyModelPattern, saveBetaPolicySettings, isPaymentTypeEnabled, togglePaymentType, providerDialogRef, bindProviderDialogRef, getProviderVisibleMethods, findProviderEnablementConflict, showProviderEnablementConflict, loadProviders, openCreateProvider, openEditProvider, handleSaveProvider, findCurrentDraftProvider, handleToggleField, handleToggleType, confirmDeleteProvider, handleReorderProviders, collectProviderUpdateRequests, handleDeleteProvider, openAffiliateConfirm, handleAffiliateConfirm, cancelAffiliateConfirm, debounceTimer, parseRebateRate, loadAffiliateUsers, onAffiliateSearchInput, changeAffiliatePage, toggleAffiliateSelectAll, toggleAffiliateSelect, openAffiliateModal, closeAffiliateModal, onAffiliateUserSearchInput, selectAffiliateUser, clearSelectedAffiliateUser, submitAffiliateModal, askResetAffiliateUser, openAffiliateBatchModal, submitAffiliateBatchModal, handleAffiliateEnabledChange, catalogLayoutOptions, codexTimezoneOptions, codexEgressCountryOptions, codexResidencyOptions, paymentGuideHref, paymentMethodsHref, claudeOAuthSystemPromptPresetOptions, claudeOAuthSystemPromptBlockTypeOptions, claudeOAuthSystemPromptCacheTTLOptions, showChannelMonitorProbeTimeouts, riskControlAllowlistedUserIds, captchaMasterEnabled, tencentCaptchaLinks, openAIAdvancedSchedulerWeightFields, authSourceDefaultsMeta, defaultSubscriptionGroupOptions, linuxdoRedirectUrlSuggestion, githubOAuthRedirectUrlSuggestion, googleOAuthRedirectUrlSuggestion, wechatRedirectUrlSuggestion, oidcRedirectUrlSuggestion, codexFingerprintNoRequired, codexVersionSourceLabel, codexEffectiveVersionLabel, siteBillingMode, siteBillingModeOptions, siteBillingModeHint, betaPolicyActionOptions, betaPolicyScopeOptions, openaiFastPolicyTierOptions, openaiFastPolicyActionOptions, openaiFastPolicyScopeOptions, allPaymentTypes, hasAnyPaymentTypeEnabled, providerKeyOptions, enabledProviderKeyOptions, loadBalanceOptions, cancelRateLimitUnitOptions, cancelRateLimitModeOptions, affiliateModalCanSubmit, setRiskControlAllowlistedUserIds, setCaptchaMasterEnabled, setSiteBillingMode }
}

type SettingsPageController = ReturnType<typeof useSettingsPageController>

export function SettingsPageView({ props, controller }: { props: any; controller: SettingsPageController }) {
  const isDesktopTabs = useMediaQuery('(min-width: 1024px)')
  const { activeTab, pricingFallbackLoaded, identityTabVisited, loading, loadFailed, saving, testingSmtp, sendingTestEmail, testEmailAddress, registrationEmailSuffixWhitelistTags, registrationEmailSuffixWhitelistDraft, forwardedClientIpHeaderDraft, tablePageSizeOptionsInput, frontendUrlAllowlistInput, adminApiKeyLoading, adminApiKeyExists, adminApiKeyMasked, adminApiKeyOperating, newAdminApiKey, subscriptionGroups, ollamaCloudUsageLoading, ollamaCloudUsageSaving, overloadCooldownLoading, overloadCooldownSaving, rateLimit429CooldownLoading, rateLimit429CooldownSaving, panelRateLimitLoading, panelRateLimitSaving, streamTimeoutLoading, streamTimeoutSaving, rectifierLoading, rectifierSaving, betaPolicyLoading, betaPolicySaving, claudeOAuthSystemPromptBlocks, captchaProviderSelection, webSearchProxies, wsTestQuery, wsTestLoading, wsTestResult, wsTestDialogOpen, codexBlacklistRows, codexWhitelistRows, codexFingerprintRows, providersLoading, providerSaving, providers, showProviderDialog, showDeleteProviderDialog, editingProvider, ollamaCloudUsageForm, overloadCooldownForm, rateLimit429CooldownForm, panelRateLimitForm, streamTimeoutForm, rectifierForm, betaPolicyForm, openaiFastPolicyForm, form, authSourceDefaults, webSearchConfig, expandedProviders, apiKeyVisible, affiliateState, affiliateModal, affiliateBatchModal, affiliateConfirmDialog, t, update, updatePath, pushPath, removeIndexPath, isZhLocale, settingsStepUp, channelMonitorModes, channelMonitorProbeTimeoutMaxSeconds, localText, bindSettingsBody, bindOutboundIdentitySettings, settingsTabs, selectSettingsTab, handleSettingsTabKeydown, loginAgreementRoutePath, getClaudeOAuthPresetLabel, addClaudeOAuthSystemPromptBlock, toggleClaudeOAuthSystemPromptBlock, removeClaudeOAuthSystemPromptBlock, moveClaudeOAuthSystemPromptBlock, markClaudeOAuthSystemPromptBlockCustom, resetClaudeOAuthSystemPromptBlocks, schedulingThresholdPlatforms, platformQuotaRows, selectCaptchaProvider, openTestDialog, toggleProviderExpand, removeWebSearchProvider, addWebSearchProvider, formatSubscribedAt, parseSubscribedAt, quotaPercentage, resetWebSearchUsage, copyApiKey, testWebSearchProvider, removeRegistrationEmailSuffixWhitelistTag, commitRegistrationEmailSuffixWhitelistDraft, handleRegistrationEmailSuffixWhitelistDraftInput, handleRegistrationEmailSuffixWhitelistDraftKeydown, handleRegistrationEmailSuffixWhitelistPaste, removeForwardedClientIpHeader, commitForwardedClientIpHeaderDraft, handleForwardedClientIpHeaderKeydown, handleForwardedClientIpHeaderPaste, addQuotaNotifyEmail, currentOrigin, setAndCopyLinuxdoRedirectUrl, setAndCopyEmailOAuthRedirectUrl, handleWeChatOpenEnabledChange, handleWeChatMPEnabledChange, handleWeChatMobileEnabledChange, setAndCopyWeChatRedirectUrl, setAndCopyOIDCRedirectUrl, addMenuItem, removeMenuItem, moveMenuItem, addEndpoint, removeEndpoint, addLoginAgreementDocument, removeLoginAgreementDocument, addCodexFingerprintRow, removeCodexFingerprintRow, addCodexBlacklistRow, removeCodexBlacklistRow, addCodexWhitelistRow, removeCodexWhitelistRow, loadSettings, addDefaultSubscription, removeDefaultSubscription, addAuthSourceDefaultSubscription, removeAuthSourceDefaultSubscription, saveSettings, testSmtpConnection, sendTestEmail, regenerateAdminApiKey, deleteAdminApiKey, copyNewKey, saveOllamaCloudUsageSettings, saveOverloadCooldownSettings, savePanelRateLimitSettings, saveRateLimit429CooldownSettings, saveStreamTimeoutSettings, saveRectifierSettings, betaPresets, commonModelPatterns, getBetaDisplayName, applyBetaPreset, addQuickPattern, openaiFastPolicyActionSummary, hasOpenAIFastPolicyTargetModels, addOpenAIFastPolicyRule, removeOpenAIFastPolicyRule, addOpenAIFastPolicyModelPattern, removeOpenAIFastPolicyModelPattern, saveBetaPolicySettings, isPaymentTypeEnabled, togglePaymentType, bindProviderDialogRef, loadProviders, openCreateProvider, openEditProvider, handleSaveProvider, handleToggleField, handleToggleType, confirmDeleteProvider, handleReorderProviders, handleDeleteProvider, handleAffiliateConfirm, cancelAffiliateConfirm, onAffiliateSearchInput, changeAffiliatePage, toggleAffiliateSelectAll, toggleAffiliateSelect, openAffiliateModal, closeAffiliateModal, onAffiliateUserSearchInput, selectAffiliateUser, clearSelectedAffiliateUser, submitAffiliateModal, askResetAffiliateUser, openAffiliateBatchModal, submitAffiliateBatchModal, handleAffiliateEnabledChange, catalogLayoutOptions, codexTimezoneOptions, codexEgressCountryOptions, codexResidencyOptions, paymentGuideHref, paymentMethodsHref, claudeOAuthSystemPromptPresetOptions, claudeOAuthSystemPromptBlockTypeOptions, claudeOAuthSystemPromptCacheTTLOptions, showChannelMonitorProbeTimeouts, riskControlAllowlistedUserIds, captchaMasterEnabled, tencentCaptchaLinks, openAIAdvancedSchedulerWeightFields, authSourceDefaultsMeta, defaultSubscriptionGroupOptions, linuxdoRedirectUrlSuggestion, githubOAuthRedirectUrlSuggestion, googleOAuthRedirectUrlSuggestion, wechatRedirectUrlSuggestion, oidcRedirectUrlSuggestion, codexFingerprintNoRequired, codexEffectiveVersionLabel, siteBillingMode, siteBillingModeOptions, siteBillingModeHint, betaPolicyActionOptions, betaPolicyScopeOptions, openaiFastPolicyTierOptions, openaiFastPolicyActionOptions, openaiFastPolicyScopeOptions, allPaymentTypes, hasAnyPaymentTypeEnabled, providerKeyOptions, enabledProviderKeyOptions, loadBalanceOptions, cancelRateLimitUnitOptions, cancelRateLimitModeOptions, affiliateModalCanSubmit, setRiskControlAllowlistedUserIds, setCaptchaMasterEnabled, setSiteBillingMode } = controller
  return (
    <>
      <div className={cls("workspace-page", props.className)}>
              <PageHead title={t('admin.settings.title')} description={t('admin.settings.description')} />
              {loading ? <div className="flex items-center justify-center py-12"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-500"></div></div> : loadFailed ? <div className="card workspace-shell p-6" role="alert">
                  <p className="text-sm text-red-700 dark:text-red-300">{t('admin.settings.failedToLoad')}</p>
                  <button className="btn btn-secondary btn-sm mt-3" type="button" onClick={loadSettings}>{t('common.retry')}</button>
                </div> : <form className="settings-workspace-form workspace-body workspace-clip"
                  onSubmit={($event: any) => { $event.preventDefault(); saveSettings() }}
                  noValidate>
                  <div className="settings-tabs-shell workspace-fixed">
                    <nav className="settings-tabs-scroll" role="tablist" aria-orientation={isDesktopTabs ? 'vertical' : 'horizontal'} aria-label={t('admin.settings.title')}>
                      <div className="settings-tabs">
                        {((settingsTabs) || []).map((tab) => (<button className={cls([
                        'settings-tab',
                        activeTab === tab.key && 'settings-tab-active',
                      ])}
                            id={`settings-tab-${tab.key}`}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === tab.key}
                            tabIndex={activeTab === tab.key ? 0 : -1}
                            onClick={() => selectSettingsTab(tab.key)}
                            onKeyDown={($event: any) => handleSettingsTabKeydown($event, tab.key)}
                            key={tab.key}>
                            <span className="settings-tab-icon"><Icon name={tab.icon} size="sm" /></span>
                            <span className="settings-tab-label">{t(`admin.settings.tabs.${tab.key}`)}</span>
                          </button>))}
                      </div>
                    </nav>
                  </div>
                  <div className="workspace-shell workspace-scroll workspace-stack space-y-6"
                    role="tabpanel"
                    aria-labelledby={`settings-tab-${activeTab}`}
                    data-test="settings-body-scroll"
                    ref={bindSettingsBody}>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'security') ? undefined : 'none' })}>
                      <AdminAccessKeysSettings />
                      {adminApiKeyExists ? <details className="card workspace-shell">
                          <summary className="cursor-pointer px-6 py-4 font-medium">{t("adminAccessKeys.legacy")}</summary>
                          <div className="section-head">
                            <div className="card-header-stack">
                              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.adminApiKey.title")}</h2>
                              <p className="mt-1 text-sm surface-muted">{t("admin.settings.adminApiKey.description")}</p>
                            </div>
                          </div>
                          <div className="section-body space-y-4">
                            <div className="surface-subcard border-amber-300 p-4">
                              <div className="flex items-start">
                                <Icon className="mt-0.5 shrink-0 text-amber-500" name="exclamationTriangle" size="md" />
                                <p className="ml-3 text-sm text-amber-700 dark:text-amber-300">{t("admin.settings.adminApiKey.securityWarning")}</p>
                              </div>
                            </div>
                            {adminApiKeyLoading ? <div className="flex items-center gap-2 surface-muted">
                                <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                                {" "}
                                {t("common.loading")}
                              </div> : <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                  <div>
                                    <label className="mb-1 block text-sm font-medium surface-muted">{t("admin.settings.adminApiKey.currentKey")}</label>
                                    <code className="rounded surface-inset px-2 py-1 font-mono text-sm text-gray-900 dark:text-gray-100">{adminApiKeyMasked}</code>
                                  </div>
                                  <div className="flex gap-2">
                                    <button className="btn btn-secondary btn-sm" type="button" onClick={regenerateAdminApiKey} disabled={adminApiKeyOperating}>
                                      {adminApiKeyOperating
                                ? t("admin.settings.adminApiKey.regenerating")
                                : t("admin.settings.adminApiKey.regenerate")}
                                    </button>
                                    <button className="btn btn-secondary btn-sm text-red-600 hover:text-red-700 dark:text-red-400"
                                      type="button"
                                      onClick={deleteAdminApiKey}
                                      disabled={adminApiKeyOperating}>{t("admin.settings.adminApiKey.delete")}</button>
                                  </div>
                                </div>
                                {newAdminApiKey ? <div className="space-y-3 surface-subcard border-emerald-300 p-4">
                                    <p className="text-sm font-medium text-green-700 dark:text-green-300">{t("admin.settings.adminApiKey.keyWarning")}</p>
                                    <div className="flex items-center gap-2">
                                      <code className="flex-1 select-all break-all rounded border border-green-300 surface-inset px-3 py-2 font-mono text-sm dark:border-green-700">{newAdminApiKey}</code>
                                      <button className="btn btn-primary btn-sm shrink-0" type="button" onClick={copyNewKey}>{t("admin.settings.adminApiKey.copyKey")}</button>
                                    </div>
                                    <p className="text-xs text-green-600 dark:text-green-400">{t("admin.settings.adminApiKey.usage")}</p>
                                  </div> : null}
                              </div>}
                          </div>
                        </details> : null}
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'gateway') ? undefined : 'none' })}>
                      <section className="card workspace-shell" aria-labelledby="gateway-ingress-timeouts-heading">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white" id="gateway-ingress-timeouts-heading">{t("admin.settings.gatewayIngressTimeouts.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.gatewayIngressTimeouts.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          {((form.gateway_ingress_timeouts) || []).map((rule, index) => (<div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,12rem)_auto]" key={index}>
                              <label className="min-w-0">
                                <span className="mb-1 block text-sm font-medium surface-muted">{t("admin.settings.gatewayIngressTimeouts.domain")}</span>
                                <input className="input w-full"
                                  type="text"
                                  placeholder="a.demo.com"
                                  spellCheck="false"
                                  disabled={saving}
                                  value={rule.domain ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'gateway_ingress_timeouts', index, 'domain'], $event.target.value.trim())}} />
                              </label>
                              <label>
                                <span className="mb-1 block text-sm font-medium surface-muted">{t("admin.settings.gatewayIngressTimeouts.seconds")}</span>
                                <input className="input w-full"
                                  type="number"
                                  min="1"
                                  step="1"
                                  disabled={saving}
                                  value={rule.timeout_seconds ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'gateway_ingress_timeouts', index, 'timeout_seconds'], Number($event.target.value))}} />
                              </label>
                              <button className="btn btn-secondary justify-self-start"
                                type="button"
                                aria-label={t('common.remove') + ' ' + (rule.domain || index + 1)}
                                disabled={saving}
                                onClick={() => removeIndexPath(['form', 'gateway_ingress_timeouts'], index)}><Icon name="trash" size="sm" /></button>
                            </div>))}
                          <button className="btn btn-secondary"
                            type="button"
                            disabled={saving}
                            onClick={() => pushPath(['form', 'gateway_ingress_timeouts'], { domain: '', timeout_seconds: 120 })}>
                            <Icon className="mr-1.5" name="plus" size="sm" />
                            {" "}
                            {t("admin.settings.gatewayIngressTimeouts.add")}
                          </button>
                        </div>
                      </section>
                      <PlatformPricingFallbackSettings disabled={saving || loadFailed || !pricingFallbackLoaded}
                        modelValue={form.pricing_fallback_models}
                        onUpdateModelValue={(v: any) => { updatePath(['form', 'pricing_fallback_models'], v)}} />
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.overloadCooldown.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.overloadCooldown.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {overloadCooldownLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment><div className="flex items-center justify-between">
                                <div>
                                  <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.overloadCooldown.enabled")}</label>
                                  <p className="text-sm surface-muted">{t("admin.settings.overloadCooldown.enabledHint")}</p>
                                </div>
                                <Toggle modelValue={overloadCooldownForm.enabled} onChange={(v: any) => { updatePath(['overloadCooldownForm', 'enabled'], v)}} />
                              </div>{overloadCooldownForm.enabled ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.overloadCooldown.cooldownMinutes")}</label>
                                    <input className="input w-32"
                                      type="number"
                                      min="1"
                                      max="120"
                                      value={overloadCooldownForm.cooldown_minutes ?? ''}
                                      onChange={($event: any) => { updatePath(['overloadCooldownForm', 'cooldown_minutes'], Number($event.target.value))}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.overloadCooldown.cooldownMinutesHint")}</p>
                                  </div>
                                </div> : null}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm"
                                  type="button"
                                  onClick={saveOverloadCooldownSettings}
                                  disabled={overloadCooldownSaving}>
                                  {overloadCooldownSaving ? <svg className="mr-1 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg> : null}
                                  {overloadCooldownSaving
                              ? t("common.saving")
                              : t("common.save")}
                                </button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.rateLimit429Cooldown.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.rateLimit429Cooldown.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {rateLimit429CooldownLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment><div className="flex items-center justify-between">
                                <div>
                                  <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.rateLimit429Cooldown.enabled")}</label>
                                  <p className="text-sm surface-muted">{t("admin.settings.rateLimit429Cooldown.enabledHint")}</p>
                                </div>
                                <Toggle modelValue={rateLimit429CooldownForm.enabled} onChange={(v: any) => { updatePath(['rateLimit429CooldownForm', 'enabled'], v)}} />
                              </div>{rateLimit429CooldownForm.enabled ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">
                                      {t(
                                "admin.settings.rateLimit429Cooldown.cooldownSeconds",
                              )}
                                    </label>
                                    <input className="input w-32"
                                      type="number"
                                      min="1"
                                      max="7200"
                                      value={rateLimit429CooldownForm.cooldown_seconds ?? ''}
                                      onChange={($event: any) => { updatePath(['rateLimit429CooldownForm', 'cooldown_seconds'], Number($event.target.value))}} />
                                    <p className="mt-1.5 text-xs surface-muted">
                                      {t(
                                "admin.settings.rateLimit429Cooldown.cooldownSecondsHint",
                              )}
                                    </p>
                                  </div>
                                </div> : null}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm"
                                  type="button"
                                  onClick={saveRateLimit429CooldownSettings}
                                  disabled={rateLimit429CooldownSaving}>
                                  {rateLimit429CooldownSaving ? <svg className="mr-1 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg> : null}
                                  {rateLimit429CooldownSaving
                              ? t("common.saving")
                              : t("common.save")}
                                </button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.streamTimeout.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.streamTimeout.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {streamTimeoutLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment><div className="flex items-center justify-between">
                                <div>
                                  <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.streamTimeout.enabled")}</label>
                                  <p className="text-sm surface-muted">{t("admin.settings.streamTimeout.enabledHint")}</p>
                                </div>
                                <Toggle modelValue={streamTimeoutForm.enabled} onChange={(v: any) => { updatePath(['streamTimeoutForm', 'enabled'], v)}} />
                              </div>{streamTimeoutForm.enabled ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.streamTimeout.action")}</label>
                                    <Select className="w-64"
                                      searchable={false}
                                      options={[{ value: 'temp_unsched', label: t('admin.settings.streamTimeout.actionTempUnsched') }, { value: 'error', label: t('admin.settings.streamTimeout.actionError') }, { value: 'none', label: t('admin.settings.streamTimeout.actionNone') }]}
                                      value={streamTimeoutForm.action}
                                      onChange={(v: any) => { updatePath(['streamTimeoutForm', 'action'], v)}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.streamTimeout.actionHint")}</p>
                                  </div>
                                  {streamTimeoutForm.action === 'temp_unsched' ? <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.streamTimeout.tempUnschedMinutes")}</label>
                                      <input className="input w-32"
                                        type="number"
                                        min="1"
                                        max="60"
                                        value={streamTimeoutForm.temp_unsched_minutes ?? ''}
                                        onChange={($event: any) => { updatePath(['streamTimeoutForm', 'temp_unsched_minutes'], Number($event.target.value))}} />
                                      <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.streamTimeout.tempUnschedMinutesHint")}</p>
                                    </div> : null}
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.streamTimeout.thresholdCount")}</label>
                                    <input className="input w-32"
                                      type="number"
                                      min="1"
                                      max="10"
                                      value={streamTimeoutForm.threshold_count ?? ''}
                                      onChange={($event: any) => { updatePath(['streamTimeoutForm', 'threshold_count'], Number($event.target.value))}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.streamTimeout.thresholdCountHint")}</p>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.streamTimeout.thresholdWindowMinutes")}</label>
                                    <input className="input w-32"
                                      type="number"
                                      min="1"
                                      max="60"
                                      value={streamTimeoutForm.threshold_window_minutes ?? ''}
                                      onChange={($event: any) => { updatePath(['streamTimeoutForm', 'threshold_window_minutes'], Number($event.target.value))}} />
                                    <p className="mt-1.5 text-xs surface-muted">
                                      {t(
                                "admin.settings.streamTimeout.thresholdWindowMinutesHint",
                              )}
                                    </p>
                                  </div>
                                </div> : null}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm"
                                  type="button"
                                  onClick={saveStreamTimeoutSettings}
                                  disabled={streamTimeoutSaving}>
                                  {streamTimeoutSaving ? <svg className="mr-1 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg> : null}
                                  {streamTimeoutSaving
                              ? t("common.saving")
                              : t("common.save")}
                                </button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.rectifier.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.rectifier.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {rectifierLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment><div className="flex items-center justify-between">
                                <div>
                                  <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.rectifier.enabled")}</label>
                                  <p className="text-sm surface-muted">{t("admin.settings.rectifier.enabledHint")}</p>
                                </div>
                                <Toggle modelValue={rectifierForm.enabled} onChange={(v: any) => { updatePath(['rectifierForm', 'enabled'], v)}} />
                              </div>{rectifierForm.enabled ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                                  <div className="flex items-center justify-between">
                                    <div>
                                      <label className="text-sm font-medium surface-muted">{t("admin.settings.rectifier.thinkingSignature")}</label>
                                      <p className="text-xs surface-muted">{t("admin.settings.rectifier.thinkingSignatureHint")}</p>
                                    </div>
                                    <Toggle modelValue={rectifierForm.thinking_signature_enabled}
                                      onChange={(v: any) => { updatePath(['rectifierForm', 'thinking_signature_enabled'], v)}} />
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <div>
                                      <label className="text-sm font-medium surface-muted">{t("admin.settings.rectifier.thinkingBudget")}</label>
                                      <p className="text-xs surface-muted">{t("admin.settings.rectifier.thinkingBudgetHint")}</p>
                                    </div>
                                    <Toggle modelValue={rectifierForm.thinking_budget_enabled} onChange={(v: any) => { updatePath(['rectifierForm', 'thinking_budget_enabled'], v)}} />
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <div>
                                      <label className="text-sm font-medium surface-muted">{t("admin.settings.rectifier.apikeySignature")}</label>
                                      <p className="text-xs surface-muted">{t("admin.settings.rectifier.apikeySignatureHint")}</p>
                                    </div>
                                    <Toggle modelValue={rectifierForm.apikey_signature_enabled}
                                      onChange={(v: any) => { updatePath(['rectifierForm', 'apikey_signature_enabled'], v)}} />
                                  </div>
                                  {rectifierForm.apikey_signature_enabled ? <div className="ml-4 space-y-3 border-l-2 border-[var(--surface-edge)] pl-4">
                                      <div>
                                        <label className="text-sm font-medium surface-muted">{t("admin.settings.rectifier.apikeyPatterns")}</label>
                                        <p className="text-xs surface-muted">{t("admin.settings.rectifier.apikeyPatternsHint")}</p>
                                      </div>
                                      {((rectifierForm.apikey_signature_patterns) || []).map((_, index) => (<div className="flex items-center gap-2" key={index}>
                                          <input className="input input-sm flex-1"
                                            type="text"
                                            placeholder={t('admin.settings.rectifier.apikeyPatternPlaceholder')}
                                            value={rectifierForm.apikey_signature_patterns[index] ?? ''}
                                            onChange={($event: any) => { updatePath(['rectifierForm', 'apikey_signature_patterns', index], $event.target.value)}} />
                                          <button className="btn btn-ghost btn-xs text-red-500 hover:text-red-700"
                                            type="button"
                                            onClick={() => removeIndexPath(['rectifierForm', 'apikey_signature_patterns'], index)}>
                                            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path>
                                            </svg>
                                          </button>
                                        </div>))}
                                      <button className="btn btn-ghost btn-xs text-primary-600 dark:text-primary-400"
                                        type="button"
                                        onClick={() => pushPath(['rectifierForm', 'apikey_signature_patterns'], '')}>{" + "}{t("admin.settings.rectifier.addPattern")}</button>
                                    </div> : null}
                                </div> : null}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm" type="button" onClick={saveRectifierSettings} disabled={rectifierSaving}>
                                  {rectifierSaving ? <svg className="mr-1 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg> : null}
                                  {rectifierSaving ? t("common.saving") : t("common.save")}
                                </button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.betaPolicy.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.betaPolicy.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {betaPolicyLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment>{((betaPolicyForm.rules) || []).map((rule, ruleIndex) => (<div className="surface-subcard p-4" key={rule.beta_token}>
                                  <div className="mb-3 flex items-center gap-2">
                                    <span className="text-sm font-medium text-gray-900 dark:text-white">{getBetaDisplayName(rule.beta_token)}</span>
                                    <span className="rounded surface-inset px-2 py-0.5 text-xs surface-muted">{rule.beta_token}</span>
                                  </div>
                                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.betaPolicy.action")}</label>
                                      <Select value={rule.action}
                                        onChange={($event: any) => updatePath(['betaPolicyForm', 'rules', ruleIndex, 'action'], $event as any)}
                                        options={betaPolicyActionOptions} />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.betaPolicy.scope")}</label>
                                      <Select value={rule.scope}
                                        onChange={($event: any) => updatePath(['betaPolicyForm', 'rules', ruleIndex, 'scope'], $event as any)}
                                        options={betaPolicyScopeOptions} />
                                    </div>
                                  </div>
                                  {rule.action === 'block' ? <div className="mt-3">
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.betaPolicy.errorMessage")}</label>
                                      <input className="input"
                                        type="text"
                                        placeholder={t('admin.settings.betaPolicy.errorMessagePlaceholder')}
                                        value={rule.error_message ?? ''}
                                        onChange={($event: any) => { updatePath(['betaPolicyForm', 'rules', ruleIndex, 'error_message'], $event.target.value)}} />
                                      <p className="mt-1 text-xs surface-muted">{t("admin.settings.betaPolicy.errorMessageHint")}</p>
                                    </div> : null}
                                  {betaPresets[rule.beta_token]?.length ? <div className="mt-3">
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.betaPolicy.quickPresets")}</label>
                                      <div className="flex flex-wrap gap-2">
                                        {((betaPresets[rule.beta_token]) || []).map((preset) => (<button className="inline-flex items-center gap-1 rounded-md border border-primary-200 bg-primary-50/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 transition-colors hover:bg-primary-100/25 dark:border-primary-800 dark:bg-primary-900/30 dark:text-primary-300 dark:hover:bg-primary-900/50"
                                            type="button"
                                            onClick={() => applyBetaPreset(rule, preset)}
                                            title={preset.description}
                                            key={preset.label}>{preset.label}</button>))}
                                      </div>
                                    </div> : null}
                                  <div className="mt-3">
                                    <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.betaPolicy.modelWhitelist")}</label>
                                    <p className="mb-2 text-xs surface-muted">{t("admin.settings.betaPolicy.modelWhitelistHint")}</p>
                                    {((rule.model_whitelist || []) || []).map((_, index) => (<div className="mb-1.5 flex items-center gap-2" key={index}>
                                        <input className="input input-sm flex-1"
                                          type="text"
                                          placeholder={t('admin.settings.betaPolicy.modelPatternPlaceholder')}
                                          value={rule.model_whitelist![index] ?? ''}
                                          onChange={($event: any) => { updatePath(['betaPolicyForm', 'rules', ruleIndex, 'model_whitelist', index], $event.target.value)}} />
                                        <button className="shrink-0 rounded p-1 text-red-400 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                          type="button"
                                          onClick={() => removeIndexPath(['betaPolicyForm', 'rules', ruleIndex, 'model_whitelist'], index)}>
                                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"></path></svg>
                                        </button>
                                      </div>))}
                                    <button className="mb-2 inline-flex items-center gap-1 text-xs text-primary-600 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                                      type="button"
                                      onClick={() => { if (!rule.model_whitelist) updatePath(['betaPolicyForm', 'rules', ruleIndex, 'model_whitelist'], []);
                              pushPath(['betaPolicyForm', 'rules', ruleIndex, 'model_whitelist'], '') }}>
                                      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"></path></svg>
                                      {" "}
                                      {t("admin.settings.betaPolicy.addModelPattern")}
                                    </button>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-xs surface-muted">{t("admin.settings.betaPolicy.commonPatterns")}:</span>
                                      {((commonModelPatterns) || []).map((pattern) => (<button className="rounded border border-[var(--surface-edge)] px-2 py-0.5 text-xs transition-colors hover:border-primary-300 hover:bg-primary-50/25 hover:text-primary-700 dark:hover:border-primary-700 dark:hover:bg-primary-900/30 dark:hover:text-primary-300 surface-control surface-muted"
                                          type="button"
                                          onClick={() => addQuickPattern(rule, pattern)}
                                          key={pattern}>{pattern}</button>))}
                                    </div>
                                  </div>
                                  {rule.model_whitelist && rule.model_whitelist.length > 0 ? <div className="mt-3">
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.betaPolicy.fallbackAction")}</label>
                                      <Select value={rule.fallback_action || 'pass'}
                                        onChange={($event: any) => updatePath(['betaPolicyForm', 'rules', ruleIndex, 'fallback_action'], $event as any)}
                                        options={betaPolicyActionOptions} />
                                      <p className="mt-1 text-xs surface-muted">{t("admin.settings.betaPolicy.fallbackActionHint")}</p>
                                      {rule.fallback_action === 'block' ? <div className="mt-2">
                                          <input className="input"
                                            type="text"
                                            placeholder={t(
                                  'admin.settings.betaPolicy.fallbackErrorMessagePlaceholder',
                                )}
                                            value={rule.fallback_error_message ?? ''}
                                            onChange={($event: any) => { updatePath(['betaPolicyForm', 'rules', ruleIndex, 'fallback_error_message'], $event.target.value)}} />
                                          <p className="mt-1 text-xs surface-muted">{t("admin.settings.betaPolicy.errorMessageHint")}</p>
                                        </div> : null}
                                    </div> : null}
                                </div>))}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm" type="button" onClick={saveBetaPolicySettings} disabled={betaPolicySaving}>
                                  {betaPolicySaving ? <svg className="mr-1 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg> : null}
                                  {betaPolicySaving ? t("common.saving") : t("common.save")}
                                </button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.openaiFastPolicy.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.openaiFastPolicy.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {openaiFastPolicyForm.rules.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-6 text-center text-sm surface-muted">{t("admin.settings.openaiFastPolicy.empty")}</div> : null}
                          {((openaiFastPolicyForm.rules) || []).map((rule, ruleIndex) => (<div className="surface-subcard p-4" key={ruleIndex}>
                              <div className="mb-3 flex items-center justify-between">
                                <span className="text-sm font-medium text-gray-900 dark:text-white">
                                  {t("admin.settings.openaiFastPolicy.ruleHeader", {
                              index: ruleIndex + 1,
                            })}
                                </span>
                                <button className="rounded p-1 text-red-400 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                  type="button"
                                  onClick={() => removeOpenAIFastPolicyRule(ruleIndex)}
                                  title={t('admin.settings.openaiFastPolicy.removeRule')}>
                                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"></path></svg>
                                </button>
                              </div>
                              <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs surface-muted"
                                data-testid={`openai-fast-policy-summary-${ruleIndex}`}>
                                <span className="font-medium surface-muted">
                                  {t(
                              hasOpenAIFastPolicyTargetModels(rule)
                                ? "admin.settings.openaiFastPolicy.summaryTargetModels"
                                : "admin.settings.openaiFastPolicy.summaryAllModels",
                            )}
                                </span>
                                <span aria-hidden="true">→</span>
                                <span className="inline-flex items-center rounded bg-primary-50/[0.15] px-2 py-0.5 font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{openaiFastPolicyActionSummary(rule.action)}</span>
                                {hasOpenAIFastPolicyTargetModels(rule) ? <Fragment><span aria-hidden="true">·</span><span className="font-medium surface-muted">
                                      {t(
                                "admin.settings.openaiFastPolicy.summaryOtherModels",
                              )}
                                    </span><span aria-hidden="true">→</span><span className="inline-flex items-center rounded surface-inset px-2 py-0.5 font-medium surface-muted">
                                      {openaiFastPolicyActionSummary(
                                rule.fallback_action || "pass",
                              )}
                                    </span></Fragment> : null}
                              </div>
                              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                <div>
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.openaiFastPolicy.serviceTier")}</label>
                                  <Select value={rule.service_tier}
                                    onChange={($event: any) => updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'service_tier'], $event as
                                | 'all'
                                | 'priority'
                                | 'flex'
                                | 'missing')}
                                    options={openaiFastPolicyTierOptions} />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.openaiFastPolicy.action")}</label>
                                  <Select value={rule.action}
                                    onChange={($event: any) => updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'action'], $event as
                                | 'pass'
                                | 'filter'
                                | 'block'
                                | 'force_priority')}
                                    options={openaiFastPolicyActionOptions} />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.openaiFastPolicy.scope")}</label>
                                  <Select value={rule.scope}
                                    onChange={($event: any) => updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'scope'], $event as
                                | 'all'
                                | 'oauth'
                                | 'apikey'
                                | 'bedrock')}
                                    options={openaiFastPolicyScopeOptions} />
                                </div>
                              </div>
                              <div className="mt-3">
                                <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.openaiFastPolicy.userIds")}</label>
                                <p className="mb-2 text-xs surface-muted">{t("admin.settings.openaiFastPolicy.userIdsHint")}</p>
                                <OpenAIFastPolicyUserSelector modelValue={rule.user_ids || []} onUpdateModelValue={($event: any) => updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'user_ids'], $event)} />
                              </div>
                              {rule.action === 'block' ? <div className="mt-3">
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.openaiFastPolicy.errorMessage")}</label>
                                  <input className="input"
                                    type="text"
                                    placeholder={t(
                              'admin.settings.openaiFastPolicy.errorMessagePlaceholder',
                            )}
                                    value={rule.error_message ?? ''}
                                    onChange={($event: any) => { updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'error_message'], $event.target.value)}} />
                                  <p className="mt-1 text-xs surface-muted">{t("admin.settings.openaiFastPolicy.errorMessageHint")}</p>
                                </div> : null}
                              <div className="mt-3"
                                role="group"
                                aria-labelledby={`openai-fast-policy-models-label-${ruleIndex}`}
                                aria-describedby={`openai-fast-policy-models-hint-${ruleIndex}`}>
                                <label className="mb-1 block text-xs font-medium surface-muted" id={`openai-fast-policy-models-label-${ruleIndex}`}>{t("admin.settings.openaiFastPolicy.modelWhitelist")}</label>
                                <p className="mb-2 text-xs surface-muted" id={`openai-fast-policy-models-hint-${ruleIndex}`}>{t("admin.settings.openaiFastPolicy.modelWhitelistHint")}</p>
                                {((rule.model_whitelist || []) || []).map((_, patternIdx) => (<div className="mb-1.5 flex items-center gap-2" key={patternIdx}>
                                    <input className="input input-sm flex-1"
                                      type="text"
                                      placeholder={t(
                                'admin.settings.openaiFastPolicy.modelPatternPlaceholder',
                              )}
                                      value={rule.model_whitelist![patternIdx] ?? ''}
                                      onChange={($event: any) => { updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'model_whitelist', patternIdx], $event.target.value)}} />
                                    <button className="shrink-0 rounded p-1 text-red-400 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                      type="button"
                                      onClick={() => removeOpenAIFastPolicyModelPattern(rule, patternIdx)}>
                                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"></path></svg>
                                    </button>
                                  </div>))}
                                <button className="mb-2 inline-flex items-center gap-1 text-xs text-primary-600 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                                  type="button"
                                  onClick={() => addOpenAIFastPolicyModelPattern(rule)}>
                                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"></path></svg>
                                  {" "}
                                  {t("admin.settings.openaiFastPolicy.addModelPattern")}
                                </button>
                              </div>
                              {hasOpenAIFastPolicyTargetModels(rule) ? <div className="mt-3">
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.openaiFastPolicy.fallbackAction")}</label>
                                  <Select value={rule.fallback_action || 'pass'}
                                    onChange={($event: any) => updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'fallback_action'], $event as
                              | 'pass'
                              | 'filter'
                              | 'block'
                              | 'force_priority')}
                                    options={openaiFastPolicyActionOptions} />
                                  <p className="mt-1 text-xs surface-muted">{t("admin.settings.openaiFastPolicy.fallbackActionHint")}</p>
                                  {rule.fallback_action === 'block' ? <div className="mt-2">
                                      <input className="input"
                                        type="text"
                                        placeholder={t(
                                'admin.settings.openaiFastPolicy.fallbackErrorMessagePlaceholder',
                              )}
                                        value={rule.fallback_error_message ?? ''}
                                        onChange={($event: any) => { updatePath(['openaiFastPolicyForm', 'rules', ruleIndex, 'fallback_error_message'], $event.target.value)}} />
                                    </div> : null}
                                </div> : null}
                            </div>))}
                          <div>
                            <button className="btn btn-secondary btn-sm inline-flex items-center gap-1" type="button" onClick={addOpenAIFastPolicyRule}>
                              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"></path></svg>
                              {" "}
                              {t("admin.settings.openaiFastPolicy.addRule")}
                            </button>
                            <p className="mt-2 text-xs surface-muted">{t("admin.settings.openaiFastPolicy.saveHint")}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'security') ? undefined : 'none' })}>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.registration.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.registration.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.enableRegistration")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.registration.enableRegistrationHint")}</p>
                            </div>
                            <Toggle modelValue={form.registration_enabled} onChange={(v: any) => { updatePath(['form', 'registration_enabled'], v)}} />
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.emailVerification")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.registration.emailVerificationHint")}</p>
                            </div>
                            <Toggle modelValue={form.email_verify_enabled} onChange={(v: any) => { updatePath(['form', 'email_verify_enabled'], v)}} />
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4">
                            <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.emailSuffixWhitelist")}</label>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.registration.emailSuffixWhitelistHint")}</p>
                            <div className="mt-3 surface-subcard p-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {((registrationEmailSuffixWhitelistTags) || []).map((suffix) => (<span className="inline-flex items-center gap-1 rounded surface-inset px-2 py-1 text-xs font-mono surface-muted" key={suffix}>
                                    <span>{suffix}</span>
                                    <button className="rounded-full hover:surface-hover hover:text-gray-700 dark:hover:bg-dark-500 dark:hover:text-white surface-control surface-muted"
                                      type="button"
                                      onClick={() => removeRegistrationEmailSuffixWhitelistTag(suffix)}><Icon className="h-3.5 w-3.5" name="x" size="xs" strokeWidth={2} /></button>
                                  </span>))}
                                <div className="flex min-w-[220px] flex-1 items-center gap-1 rounded border border-transparent px-2 py-1 focus-within:border-primary-300 dark:focus-within:border-primary-700">
                                  <input className="w-full bg-transparent text-sm font-mono text-gray-900 outline-hidden placeholder:text-gray-400 dark:text-white dark:placeholder:text-gray-500"
                                    type="text"
                                    placeholder={t(
                                  'admin.settings.registration.emailSuffixWhitelistPlaceholder',
                                )}
                                    onInput={handleRegistrationEmailSuffixWhitelistDraftInput}
                                    onKeyDown={handleRegistrationEmailSuffixWhitelistDraftKeydown}
                                    onBlur={commitRegistrationEmailSuffixWhitelistDraft}
                                    onPaste={handleRegistrationEmailSuffixWhitelistPaste}
                                    value={registrationEmailSuffixWhitelistDraft ?? ''}
                                    onChange={($event: any) => { update({ registrationEmailSuffixWhitelistDraft: $event.target.value })}} />
                                </div>
                              </div>
                            </div>
                            <p className="mt-2 text-xs surface-muted">
                              {t(
                            "admin.settings.registration.emailSuffixWhitelistInputHint",
                          )}
                            </p>
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.emailDomainQuota")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.registration.emailDomainQuotaHint")}</p>
                            </div>
                            <Toggle modelValue={form.registration_email_domain_quota_enabled}
                              onChange={(v: any) => { updatePath(['form', 'registration_email_domain_quota_enabled'], v)}} />
                          </div>
                          <RegistrationEmailBlacklistEditor />
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.invitationCode")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.registration.invitationCodeHint")}</p>
                            </div>
                            <Toggle modelValue={form.invitation_code_enabled} onChange={(v: any) => { updatePath(['form', 'invitation_code_enabled'], v)}} />
                          </div>
                          {form.email_verify_enabled ? <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                              <div>
                                <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.passwordReset")}</label>
                                <p className="text-sm surface-muted">{t("admin.settings.registration.passwordResetHint")}</p>
                              </div>
                              <Toggle modelValue={form.password_reset_enabled} onChange={(v: any) => { updatePath(['form', 'password_reset_enabled'], v)}} />
                            </div> : null}
                          {form.email_verify_enabled && form.password_reset_enabled ? <div className="border-t border-[var(--surface-edge)] pt-4">
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.registration.frontendUrl")}</label>
                              <input className="input"
                                type="url"
                                placeholder={t('admin.settings.registration.frontendUrlPlaceholder')}
                                value={form.frontend_url ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'frontend_url'], $event.target.value)}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.registration.frontendUrlHint")}</p>
                              <div className="mt-4">
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.registration.frontendUrlAllowlist")}</label>
                                <textarea className="input font-mono text-sm"
                                  rows={3}
                                  data-testid="frontend-url-allowlist-input"
                                  placeholder={t('admin.settings.registration.frontendUrlAllowlistPlaceholder')}
                                  value={frontendUrlAllowlistInput ?? ''}
                                  onChange={($event: any) => { update({ frontendUrlAllowlistInput: $event.target.value })}} />
                                <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.registration.frontendUrlAllowlistHint")}</p>
                              </div>
                            </div> : null}
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.registration.totp")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.registration.totpHint")}</p>
                              {!form.totp_encryption_key_configured ? <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">{t("admin.settings.registration.totpKeyNotConfigured")}</p> : null}
                            </div>
                            <Toggle disabled={!form.totp_encryption_key_configured}
                              modelValue={form.totp_enabled}
                              onChange={(v: any) => { updatePath(['form', 'totp_enabled'], v)}} />
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="passkey-settings">
                            <div className="flex items-start justify-between gap-4">
                              <div>
                                <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.security.passkey")}</label>
                                <p className="text-sm surface-muted">{t("admin.settings.security.passkeyHint")}</p>
                              </div>
                              <Toggle data-testid="passkey-toggle"
                                disabled={!form.passkey_configured}
                                modelValue={form.passkey_enabled}
                                onChange={(v: any) => { updatePath(['form', 'passkey_enabled'], v)}} />
                            </div>
                            <div className={cls("mt-3 rounded-lg border px-3 py-2 text-sm", form.passkey_configured
                            ? 'border-green-200 bg-green-50/[0.15] text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300'
                            : 'border-amber-200 bg-amber-50/[0.15] text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300')}
                              data-testid="passkey-config-status">
                              <p className="font-medium">
                                {form.passkey_configured
                              ? t("admin.settings.security.passkeyConfigured")
                              : t("admin.settings.security.passkeyNotConfigured")}
                              </p>
                              <p className="mt-1 break-all">
                                {t("admin.settings.security.passkeyRPID")}
                                {": "}
                                {form.passkey_rp_id ||
                            t("admin.settings.security.passkeyValueNotConfigured")}
                              </p>
                              <p className="mt-1 break-all">
                                {t("admin.settings.security.passkeyOrigins")}
                                {": "}
                                {form.passkey_rp_origins.length > 0
                              ? form.passkey_rp_origins.join(", ")
                              : t(
                                  "admin.settings.security.passkeyValueNotConfigured",
                                )}
                              </p>
                              {!form.passkey_configured ? <p className="mt-2">{t("admin.settings.security.passkeyDeploymentHint")}</p> : null}
                            </div>
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.security.stepUp")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.security.stepUpHint")}</p>
                            </div>
                            <Toggle modelValue={form.step_up_enabled} onChange={(v: any) => { updatePath(['form', 'step_up_enabled'], v)}} />
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.security.sessionBinding")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.security.sessionBindingHint")}</p>
                            </div>
                            <Toggle modelValue={form.session_binding_enabled} onChange={(v: any) => { updatePath(['form', 'session_binding_enabled'], v)}} />
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.security.auditRetention")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.security.auditRetentionHint")}</p>
                            </div>
                            <input className="input w-28 text-right"
                              type="number"
                              min="0"
                              value={form.audit_log_retention_days ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'audit_log_retention_days'], Number($event.target.value))}} />
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.ipAccessControl.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.ipAccessControl.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t("admin.settings.ipAccessControl.enabled")}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.ipAccessControl.enabledHint")}</p>
                            </div>
                            <Toggle modelValue={form.global_ip_access_control_enabled} onChange={(v: any) => { updatePath(['form', 'global_ip_access_control_enabled'], v)}} />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-4">
                            <p className="max-w-3xl text-sm leading-6 surface-muted">{t("admin.settings.ipAccessControl.hint")}</p>
                            <RouterLink className={cls("btn btn-secondary", { 'pointer-events-none opacity-50': !form.global_ip_access_control_enabled })}
                              to="/admin/ip-access-control">
                              <Icon className="mr-1.5" name="shield" size="sm" />
                              {" "}
                              {t("admin.settings.ipAccessControl.manage")}
                            </RouterLink>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.apiKeyAcl.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.apiKeyAcl.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.apiKeyAcl.trustForwardedIp")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.apiKeyAcl.trustForwardedIpHint")}</p>
                            </div>
                            <Toggle modelValue={form.api_key_acl_trust_forwarded_ip} onChange={(v: any) => { updatePath(['form', 'api_key_acl_trust_forwarded_ip'], v)}} />
                          </div>
                          {form.api_key_acl_trust_forwarded_ip ? <div className="border-t border-[var(--surface-edge)] pt-4">
                              <label className="font-medium text-gray-900 dark:text-white" htmlFor="forwarded-client-ip-headers">{t("admin.settings.apiKeyAcl.forwardedClientIpHeaders")}</label>
                              <p className="mt-1 text-sm surface-muted">{t("admin.settings.apiKeyAcl.forwardedClientIpHeadersHint")}</p>
                              <div className="mt-3 surface-subcard p-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  {((form.forwarded_client_ip_headers) || []).map((header) => (<span className="inline-flex items-center gap-1 rounded surface-inset px-2 py-1 text-xs font-mono surface-muted"
                                      data-testid="forwarded-client-ip-header-tag"
                                      key={header}>
                                      <span>{header}</span>
                                      <button className="rounded-full hover:surface-hover hover:text-gray-700 dark:hover:bg-dark-500 dark:hover:text-white surface-control surface-muted"
                                        type="button"
                                        aria-label={t('admin.settings.apiKeyAcl.removeForwardedClientIpHeader', { header })}
                                        onClick={() => removeForwardedClientIpHeader(header)}><Icon className="h-3.5 w-3.5" name="x" size="xs" strokeWidth={2} /></button>
                                    </span>))}
                                  <div className="flex min-w-[220px] flex-1 items-center gap-1 rounded border border-transparent px-2 py-1 focus-within:border-primary-300 dark:focus-within:border-primary-700">
                                    <input className="w-full bg-transparent text-sm font-mono text-gray-900 outline-hidden placeholder:text-gray-400 dark:text-white dark:placeholder:text-gray-500"
                                      id="forwarded-client-ip-headers"
                                      data-testid="forwarded-client-ip-headers-input"
                                      type="text"
                                      placeholder={t('admin.settings.apiKeyAcl.forwardedClientIpHeadersPlaceholder')}
                                      onKeyDown={handleForwardedClientIpHeaderKeydown}
                                      onBlur={commitForwardedClientIpHeaderDraft}
                                      onPaste={handleForwardedClientIpHeaderPaste}
                                      value={forwardedClientIpHeaderDraft ?? ''}
                                      onChange={($event: any) => { update({ forwardedClientIpHeaderDraft: $event.target.value })}} />
                                  </div>
                                </div>
                              </div>
                              <p className="mt-2 text-xs surface-muted">{t("admin.settings.apiKeyAcl.forwardedClientIpHeadersRiskHint")}</p>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <div className="flex items-center gap-2">
                              <Icon className="text-primary-500" name="shield" size="md" />
                              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.panelRateLimit.title")}</h2>
                            </div>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.panelRateLimit.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {panelRateLimitLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment><div className="rounded-lg border border-sky-200 bg-sky-50/[0.15] p-4 dark:border-sky-800 dark:bg-sky-900/20">
                                <div className="flex items-start">
                                  <Icon className="mt-0.5 shrink-0 text-sky-500" name="infoCircle" size="md" />
                                  <p className="ml-3 text-sm text-sky-700 dark:text-sky-300">{t("admin.settings.panelRateLimit.proxySafeNote")}</p>
                                </div>
                              </div><div className="flex items-center justify-between">
                                <div>
                                  <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.panelRateLimit.enabled")}</label>
                                  <p className="text-sm surface-muted">{t("admin.settings.panelRateLimit.enabledHint")}</p>
                                </div>
                                <Toggle modelValue={panelRateLimitForm.enabled} onChange={(v: any) => { updatePath(['panelRateLimitForm', 'enabled'], v)}} />
                              </div>{panelRateLimitForm.enabled ? <div className="space-y-5 border-t border-[var(--surface-edge)] pt-4">
                                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.panelRateLimit.userRpm")}</label>
                                      <div className="flex items-center gap-2">
                                        <input className="input w-32"
                                          data-testid="panel-rate-limit-user-rpm"
                                          type="number"
                                          min="0"
                                          max="100000"
                                          value={panelRateLimitForm.user_rpm ?? ''}
                                          onChange={($event: any) => { updatePath(['panelRateLimitForm', 'user_rpm'], Number($event.target.value))}} />
                                        <span className="text-sm surface-muted">{t("admin.settings.panelRateLimit.perMinute")}</span>
                                      </div>
                                      <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.panelRateLimit.userRpmHint")}</p>
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.panelRateLimit.heavyRpm")}</label>
                                      <div className="flex items-center gap-2">
                                        <input className="input w-32"
                                          type="number"
                                          min="0"
                                          max="100000"
                                          value={panelRateLimitForm.heavy_rpm ?? ''}
                                          onChange={($event: any) => { updatePath(['panelRateLimitForm', 'heavy_rpm'], Number($event.target.value))}} />
                                        <span className="text-sm surface-muted">{t("admin.settings.panelRateLimit.perMinute")}</span>
                                      </div>
                                      <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.panelRateLimit.heavyRpmHint")}</p>
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.panelRateLimit.publicIpRpm")}</label>
                                      <div className="flex items-center gap-2">
                                        <input className="input w-32"
                                          type="number"
                                          min="0"
                                          max="100000"
                                          value={panelRateLimitForm.public_ip_rpm ?? ''}
                                          onChange={($event: any) => { updatePath(['panelRateLimitForm', 'public_ip_rpm'], Number($event.target.value))}} />
                                        <span className="text-sm surface-muted">{t("admin.settings.panelRateLimit.perMinute")}</span>
                                      </div>
                                      <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.panelRateLimit.publicIpRpmHint")}</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                                    <div>
                                      <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.panelRateLimit.exemptAdmin")}</label>
                                      <p className="text-sm surface-muted">{t("admin.settings.panelRateLimit.exemptAdminHint")}</p>
                                    </div>
                                    <Toggle modelValue={panelRateLimitForm.exempt_admin} onChange={(v: any) => { updatePath(['panelRateLimitForm', 'exempt_admin'], v)}} />
                                  </div>
                                </div> : null}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm"
                                  type="button"
                                  data-testid="panel-rate-limit-save"
                                  onClick={savePanelRateLimitSettings}
                                  disabled={panelRateLimitSaving}>
                                  {panelRateLimitSaving ? <svg className="mr-1 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                    </svg> : null}
                                  {panelRateLimitSaving
                              ? t("common.saving")
                              : t("common.save")}
                                </button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.captcha.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.captcha.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.captcha.enable")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.captcha.enableHint")}</p>
                            </div>
                            <Toggle data-testid="captcha-enabled-toggle"
                              modelValue={captchaMasterEnabled}
                              onChange={(v: any) => { setCaptchaMasterEnabled(v)}} />
                          </div>
                          {captchaMasterEnabled ? <div className="border-t border-[var(--surface-edge)] pt-4">
                              <div className="mb-6">
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.captcha.provider")}</label>
                                <div className="grid grid-cols-3 gap-2 rounded-lg surface-inset p-1">
                                  <button className={cls("inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition surface-control", captchaProviderSelection === 'turnstile'
                                ? 'surface-field text-primary-700 shadow-sm dark:text-primary-300'
                                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white')}
                                    type="button"
                                    data-testid="captcha-provider-turnstile"
                                    onClick={() => selectCaptchaProvider('turnstile')}>{t("admin.settings.captcha.providerTurnstile")}</button>
                                  <button className={cls("inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition surface-control", captchaProviderSelection === 'tencent'
                                ? 'surface-field text-primary-700 shadow-sm dark:text-primary-300'
                                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white')}
                                    type="button"
                                    data-testid="captcha-provider-tencent"
                                    onClick={() => selectCaptchaProvider('tencent')}>{t("admin.settings.captcha.providerTencent")}</button>
                                  <button className={cls("inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition surface-control", captchaProviderSelection === 'aliyun'
                                ? 'surface-field text-primary-700 shadow-sm dark:text-primary-300'
                                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white')}
                                    type="button"
                                    data-testid="captcha-provider-aliyun"
                                    onClick={() => selectCaptchaProvider('aliyun')}>{t("admin.settings.captcha.providerAliyun")}</button>
                                </div>
                              </div>
                              {captchaProviderSelection === 'turnstile' ? <div className="grid grid-cols-1 gap-6">
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.turnstile.siteKey")}</label>
                                    <input className="input font-mono text-sm"
                                      type="text"
                                      placeholder="0x4AAAAAAA..."
                                      value={form.turnstile_site_key ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'turnstile_site_key'], $event.target.value)}} />
                                    <p className="mt-1.5 text-xs surface-muted">
                                      {t("admin.settings.turnstile.siteKeyHint")}
                                      {" "}
                                      <a className="text-primary-600 hover:text-primary-500" href="https://dash.cloudflare.com/" target="_blank" rel="noreferrer">{t("admin.settings.turnstile.cloudflareDashboard")}</a>
                                    </p>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.turnstile.secretKey")}</label>
                                    <input className="input font-mono text-sm"
                                      type="password"
                                      placeholder="0x4AAAAAAA..."
                                      value={form.turnstile_secret_key ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'turnstile_secret_key'], $event.target.value)}} />
                                    <p className="mt-1.5 text-xs surface-muted">
                                      {form.turnstile_secret_key_configured
                                ? t(
                                    "admin.settings.turnstile.secretKeyConfiguredHint",
                                  )
                                : t("admin.settings.turnstile.secretKeyHint")}
                                    </p>
                                  </div>
                                </div> : captchaProviderSelection === 'tencent' ? <div>
                                  <div className="mb-6 max-w-sm">
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.tencentCaptcha.region")}</label>
                                    <div className="segmented-control" role="group" aria-label={t("admin.settings.tencentCaptcha.region")}>
                                      <button className="segmented-option"
                                        type="button"
                                        aria-pressed={form.tencent_captcha_region !== 'intl'}
                                        data-testid="tencent-captcha-region-cn"
                                        onClick={() => updatePath(['form', 'tencent_captcha_region'], 'cn')}>{t("admin.settings.tencentCaptcha.regionCn")}</button>
                                      <button className="segmented-option"
                                        type="button"
                                        aria-pressed={form.tencent_captcha_region === 'intl'}
                                        data-testid="tencent-captcha-region-intl"
                                        onClick={() => updatePath(['form', 'tencent_captcha_region'], 'intl')}>{t("admin.settings.tencentCaptcha.regionIntl")}</button>
                                    </div>
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.tencentCaptcha.regionHint")}</p>
                                  </div>
                                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                    <div className="md:col-span-2">
                                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("admin.settings.tencentCaptcha.appCredentialsTitle")}</h3>
                                      <p className="mt-1 text-xs surface-muted">{t("admin.settings.tencentCaptcha.appCredentialsHint")}</p>
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.tencentCaptcha.appId")}</label>
                                      <input className="input font-mono text-sm"
                                        type="text"
                                        inputMode="numeric"
                                        placeholder="123456789"
                                        value={form.tencent_captcha_app_id ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'tencent_captcha_app_id'], $event.target.value)}} />
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.tencentCaptcha.appSecretKey")}</label>
                                      <input className="input font-mono text-sm"
                                        type="password"
                                        autoComplete="new-password"
                                        placeholder={t('admin.settings.tencentCaptcha.keepExisting')}
                                        value={form.tencent_captcha_app_secret_key ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'tencent_captcha_app_secret_key'], $event.target.value)}} />
                                      <p className="mt-1.5 text-xs surface-muted">
                                        {form.tencent_captcha_app_secret_key_configured ? t("admin.settings.tencentCaptcha.configured") : t("admin.settings.tencentCaptcha.required")}
                                      </p>
                                    </div>
                                    <div className="border-t border-[var(--surface-edge)] pt-5 md:col-span-2">
                                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("admin.settings.tencentCaptcha.cloudCredentialsTitle")}</h3>
                                      <p className="mt-1 text-xs surface-muted">{t("admin.settings.tencentCaptcha.cloudCredentialsHint")}</p>
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.tencentCaptcha.cloudSecretId")}</label>
                                      <input className="input font-mono text-sm"
                                        type="password"
                                        autoComplete="new-password"
                                        placeholder={t('admin.settings.tencentCaptcha.keepExisting')}
                                        value={form.tencent_captcha_cloud_secret_id ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'tencent_captcha_cloud_secret_id'], $event.target.value)}} />
                                      <p className="mt-1.5 text-xs surface-muted">
                                        {form.tencent_captcha_cloud_secret_id_configured ? t("admin.settings.tencentCaptcha.configured") : t("admin.settings.tencentCaptcha.required")}
                                      </p>
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.tencentCaptcha.cloudSecretKey")}</label>
                                      <input className="input font-mono text-sm"
                                        type="password"
                                        autoComplete="new-password"
                                        placeholder={t('admin.settings.tencentCaptcha.keepExisting')}
                                        value={form.tencent_captcha_cloud_secret_key ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'tencent_captcha_cloud_secret_key'], $event.target.value)}} />
                                      <p className="mt-1.5 text-xs surface-muted">
                                        {form.tencent_captcha_cloud_secret_key_configured ? t("admin.settings.tencentCaptcha.configured") : t("admin.settings.tencentCaptcha.required")}
                                      </p>
                                    </div>
                                  </div>
                                  <p className="mt-5 text-xs surface-muted">{t("admin.settings.tencentCaptcha.camPermissionHint")}</p>
                                  <p className="mt-2 text-xs surface-muted">{t("admin.settings.tencentCaptcha.aidEncryptedHint")}</p>
                                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                                    <a className="text-primary-600 hover:text-primary-500"
                                      href={tencentCaptchaLinks.console}
                                      target="_blank"
                                      rel="noopener noreferrer">{t("admin.settings.tencentCaptcha.openCaptchaConsole")}</a>
                                    <a className="text-primary-600 hover:text-primary-500"
                                      href={tencentCaptchaLinks.cloudKeys}
                                      target="_blank"
                                      rel="noopener noreferrer">{t("admin.settings.tencentCaptcha.createCloudKeys")}</a>
                                    <a className="text-primary-600 hover:text-primary-500"
                                      href={tencentCaptchaLinks.webDocs}
                                      target="_blank"
                                      rel="noopener noreferrer">{t("admin.settings.tencentCaptcha.openWebDocs")}</a>
                                  </div>
                                </div> : <div className="grid grid-cols-1 gap-6">
                                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.aliyunCaptcha.region")}</label>
                                      <div className="segmented-control" role="group" aria-label={t("admin.settings.aliyunCaptcha.region")}>
                                        <button className="segmented-option"
                                          type="button"
                                          aria-pressed={form.aliyun_captcha_region !== 'sgp'}
                                          onClick={() => updatePath(['form', 'aliyun_captcha_region'], 'cn')}>{t("admin.settings.aliyunCaptcha.regionCn")}</button>
                                        <button className="segmented-option"
                                          type="button"
                                          aria-pressed={form.aliyun_captcha_region === 'sgp'}
                                          onClick={() => updatePath(['form', 'aliyun_captcha_region'], 'sgp')}>{t("admin.settings.aliyunCaptcha.regionSgp")}</button>
                                      </div>
                                      <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.aliyunCaptcha.regionHint")}</p>
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.aliyunCaptcha.prefix")}</label>
                                      <input className="input font-mono text-sm"
                                        type="text"
                                        placeholder="14xxxxx"
                                        value={form.aliyun_captcha_prefix ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'aliyun_captcha_prefix'], $event.target.value)}} />
                                      <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.aliyunCaptcha.prefixHint")}</p>
                                    </div>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.aliyunCaptcha.sceneId")}</label>
                                    <input className="input font-mono text-sm"
                                      type="text"
                                      placeholder="1cxxxxxx"
                                      value={form.aliyun_captcha_scene_id ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'aliyun_captcha_scene_id'], $event.target.value)}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.aliyunCaptcha.sceneIdHint")}</p>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.aliyunCaptcha.accessKeyId")}</label>
                                    <input className="input font-mono text-sm"
                                      type="text"
                                      placeholder="LTAI..."
                                      value={form.aliyun_captcha_access_key_id ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'aliyun_captcha_access_key_id'], $event.target.value)}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.aliyunCaptcha.accessKeyIdHint")}</p>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.aliyunCaptcha.accessKeySecret")}</label>
                                    <input className="input font-mono text-sm"
                                      type="password"
                                      autoComplete="new-password"
                                      placeholder="••••••••"
                                      value={form.aliyun_captcha_access_key_secret ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'aliyun_captcha_access_key_secret'], $event.target.value)}} />
                                    <p className="mt-1.5 text-xs surface-muted">
                                      {form.aliyun_captcha_access_key_secret_configured
                                ? t(
                                    "admin.settings.aliyunCaptcha.accessKeySecretConfiguredHint",
                                  )
                                : t("admin.settings.aliyunCaptcha.accessKeySecretHint")}
                                    </p>
                                  </div>
                                </div>}
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.linuxdo.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.linuxdo.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.linuxdo.enable")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.linuxdo.enableHint")}</p>
                            </div>
                            <Toggle modelValue={form.linuxdo_connect_enabled} onChange={(v: any) => { updatePath(['form', 'linuxdo_connect_enabled'], v)}} />
                          </div>
                          {form.linuxdo_connect_enabled ? <div className="border-t border-[var(--surface-edge)] pt-4">
                              <div className="grid grid-cols-1 gap-6">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.linuxdo.clientId")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.linuxdo.clientIdPlaceholder')}
                                    value={form.linuxdo_connect_client_id ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'linuxdo_connect_client_id'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.linuxdo.clientIdHint")}</p>
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.linuxdo.clientSecret")}</label>
                                  <input className="input font-mono text-sm"
                                    type="password"
                                    placeholder={form.linuxdo_connect_client_secret_configured
                                ? t(
                                    'admin.settings.linuxdo.clientSecretConfiguredPlaceholder',
                                  )
                                : t('admin.settings.linuxdo.clientSecretPlaceholder')}
                                    value={form.linuxdo_connect_client_secret ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'linuxdo_connect_client_secret'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">
                                    {form.linuxdo_connect_client_secret_configured
                                ? t(
                                    "admin.settings.linuxdo.clientSecretConfiguredHint",
                                  )
                                : t("admin.settings.linuxdo.clientSecretHint")}
                                  </p>
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.linuxdo.redirectUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.linuxdo.redirectUrlPlaceholder')}
                                    value={form.linuxdo_connect_redirect_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'linuxdo_connect_redirect_url'], $event.target.value)}} />
                                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                                    <button className="btn btn-secondary btn-sm w-fit" type="button" onClick={setAndCopyLinuxdoRedirectUrl}>{t("admin.settings.linuxdo.quickSetCopy")}</button>
                                    {linuxdoRedirectUrlSuggestion ? <code className="select-all break-all rounded surface-inset px-2 py-1 font-mono text-xs surface-muted">{linuxdoRedirectUrlSuggestion}</code> : null}
                                  </div>
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.linuxdo.redirectUrlHint")}</p>
                                </div>
                              </div>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{localText("邮箱快捷登录", "Email OAuth Sign-in")}</h2>
                            <p className="mt-1 text-sm surface-muted">
                              {localText(
                            "开启 GitHub 或 Google 邮箱授权登录后，系统会读取已验证邮箱，存在则直接登录，不存在则自动注册。",
                            "After GitHub or Google email OAuth is enabled, the system reads a verified email, signs in matching users, and auto-registers missing users.",
                          )}
                            </p>
                          </div>
                        </div>
                        <div className="section-body space-y-6">
                          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                            <div className="surface-subcard p-4">
                              <div className="flex items-start justify-between gap-4">
                                <div>
                                  <h3 className="font-medium text-gray-900 dark:text-white">{" GitHub "}</h3>
                                  <p className="mt-1 text-sm surface-muted">
                                    {localText(
                                  "GitHub OAuth App 需要 read:user user:email 权限，回调地址填写下方后端地址。",
                                  "GitHub OAuth App needs read:user user:email scopes. Use the backend callback URL below.",
                                )}
                                  </p>
                                </div>
                                <Toggle modelValue={form.github_oauth_enabled} onChange={(v: any) => { updatePath(['form', 'github_oauth_enabled'], v)}} />
                              </div>
                              {form.github_oauth_enabled ? <div className="mt-4 space-y-4">
                                  <div className="rounded-lg surface-inset px-3 py-2 text-xs surface-muted">
                                    {isZhLocale ? <Fragment>{" 开通引导：GitHub Settings → Developer settings → "}<a className="font-medium text-primary-600 hover:underline dark:text-primary-400"
                                          data-testid="github-oauth-apps-guide-link"
                                          href="https://github.com/settings/developers"
                                          target="_blank"
                                          rel="noopener noreferrer">OAuth Apps</a>{" → New OAuth App；Homepage URL 填站点域名，Authorization callback URL 填下面的后端回调地址。 "}</Fragment> : <Fragment>{" Setup guide: GitHub Settings → Developer settings → "}<a className="font-medium text-primary-600 hover:underline dark:text-primary-400"
                                          data-testid="github-oauth-apps-guide-link"
                                          href="https://github.com/settings/developers"
                                          target="_blank"
                                          rel="noopener noreferrer">OAuth Apps</a>{" → New OAuth App. Use your site origin as Homepage URL and the backend callback URL below as Authorization callback URL. "}</Fragment>}
                                  </div>
                                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">Client ID</label>
                                      <input className="input font-mono text-sm"
                                        type="text"
                                        placeholder="GitHub OAuth Client ID"
                                        value={form.github_oauth_client_id ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'github_oauth_client_id'], $event.target.value)}} />
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">Client Secret</label>
                                      <input className="input font-mono text-sm"
                                        type="password"
                                        placeholder={form.github_oauth_client_secret_configured
                                    ? localText('密钥已配置，留空以保留当前值。', 'Secret configured. Leave empty to keep the current value.')
                                    : 'GitHub OAuth Client Secret'}
                                        value={form.github_oauth_client_secret ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'github_oauth_client_secret'], $event.target.value)}} />
                                    </div>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{localText("后端回调地址", "Backend Callback URL")}</label>
                                    <input className="input font-mono text-sm"
                                      type="url"
                                      placeholder="https://your-domain.com/api/v1/auth/oauth/github/callback"
                                      value={form.github_oauth_redirect_url ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'github_oauth_redirect_url'], $event.target.value)}} />
                                    <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                                      <button className="btn btn-secondary btn-sm w-fit"
                                        type="button"
                                        onClick={() => setAndCopyEmailOAuthRedirectUrl('github')}>{localText("生成并复制", "Generate and copy")}</button>
                                      {githubOAuthRedirectUrlSuggestion ? <code className="select-all break-all rounded surface-inset px-2 py-1 font-mono text-xs surface-muted">{githubOAuthRedirectUrlSuggestion}</code> : null}
                                    </div>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{localText("前端回跳地址", "Frontend Callback URL")}</label>
                                    <input className="input font-mono text-sm"
                                      type="text"
                                      placeholder="/auth/oauth/callback"
                                      value={form.github_oauth_frontend_redirect_url ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'github_oauth_frontend_redirect_url'], $event.target.value)}} />
                                  </div>
                                </div> : null}
                            </div>
                            <div className="surface-subcard p-4">
                              <div className="flex items-start justify-between gap-4">
                                <div>
                                  <h3 className="font-medium text-gray-900 dark:text-white">{" Google "}</h3>
                                  <p className="mt-1 text-sm surface-muted">
                                    {localText(
                                  "Google OAuth 客户端需要 openid email profile 范围，并在凭据里登记后端回调地址。",
                                  "Google OAuth client needs openid email profile scopes and the backend callback URL registered in credentials.",
                                )}
                                  </p>
                                </div>
                                <Toggle modelValue={form.google_oauth_enabled} onChange={(v: any) => { updatePath(['form', 'google_oauth_enabled'], v)}} />
                              </div>
                              {form.google_oauth_enabled ? <div className="mt-4 space-y-4">
                                  <div className="rounded-lg surface-inset px-3 py-2 text-xs surface-muted">
                                    {localText(
                                "开通引导：Google Cloud Console → APIs & Services → OAuth consent screen 完成同意屏幕；Credentials → Create Credentials → OAuth client ID，类型选择 Web application，并把下面地址加入 Authorized redirect URIs。",
                                "Setup guide: Google Cloud Console → APIs & Services → OAuth consent screen, then Credentials → Create Credentials → OAuth client ID, choose Web application, and add the URL below to Authorized redirect URIs.",
                              )}
                                  </div>
                                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">Client ID</label>
                                      <input className="input font-mono text-sm"
                                        type="text"
                                        placeholder="Google OAuth Client ID"
                                        value={form.google_oauth_client_id ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'google_oauth_client_id'], $event.target.value)}} />
                                    </div>
                                    <div>
                                      <label className="mb-2 block text-sm font-medium surface-muted">Client Secret</label>
                                      <input className="input font-mono text-sm"
                                        type="password"
                                        placeholder={form.google_oauth_client_secret_configured
                                    ? localText('密钥已配置，留空以保留当前值。', 'Secret configured. Leave empty to keep the current value.')
                                    : 'Google OAuth Client Secret'}
                                        value={form.google_oauth_client_secret ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'google_oauth_client_secret'], $event.target.value)}} />
                                    </div>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{localText("后端回调地址", "Backend Callback URL")}</label>
                                    <input className="input font-mono text-sm"
                                      type="url"
                                      placeholder="https://your-domain.com/api/v1/auth/oauth/google/callback"
                                      value={form.google_oauth_redirect_url ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'google_oauth_redirect_url'], $event.target.value)}} />
                                    <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                                      <button className="btn btn-secondary btn-sm w-fit"
                                        type="button"
                                        onClick={() => setAndCopyEmailOAuthRedirectUrl('google')}>{localText("生成并复制", "Generate and copy")}</button>
                                      {googleOAuthRedirectUrlSuggestion ? <code className="select-all break-all rounded surface-inset px-2 py-1 font-mono text-xs surface-muted">{googleOAuthRedirectUrlSuggestion}</code> : null}
                                    </div>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted">{localText("前端回跳地址", "Frontend Callback URL")}</label>
                                    <input className="input font-mono text-sm"
                                      type="text"
                                      placeholder="/auth/oauth/callback"
                                      value={form.google_oauth_frontend_redirect_url ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'google_oauth_frontend_redirect_url'], $event.target.value)}} />
                                  </div>
                                </div> : null}
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.wechatConnect.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.wechatConnect.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.wechatConnect.enabledLabel")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.wechatConnect.enabledHint")}</p>
                            </div>
                            <Toggle data-testid="wechat-connect-enabled"
                              modelValue={form.wechat_connect_enabled}
                              onChange={(v: any) => { updatePath(['form', 'wechat_connect_enabled'], v)}} />
                          </div>
                          {form.wechat_connect_enabled ? <div className="space-y-6 border-t border-[var(--surface-edge)] pt-4">
                              <div className="space-y-4">
                                <div className="surface-subcard p-4">
                                  <div className="flex items-start justify-between gap-4">
                                    <div>
                                      <h3 className="font-medium text-gray-900 dark:text-white">{localText("PC 应用", "PC App")}</h3>
                                      <p className="mt-1 text-sm surface-muted">
                                        {localText(
                                    "桌面浏览器通过微信开放平台扫码登录。可与公众号或移动应用同时存在。",
                                    "Desktop browsers sign in through WeChat Open Platform QR login. This can coexist with Official Account or Mobile App.",
                                  )}
                                      </p>
                                    </div>
                                    <Toggle modelValue={form.wechat_connect_open_enabled}
                                      data-testid="wechat-connect-open-enabled"
                                      onChange={handleWeChatOpenEnabledChange} />
                                  </div>
                                  {form.wechat_connect_open_enabled ? <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{localText("PC AppID", "PC App ID")}</label>
                                        <input className="input font-mono text-sm"
                                          data-testid="wechat-connect-open-app-id"
                                          type="text"
                                          placeholder={localText(
                                    '微信开放平台 PC 应用 AppID',
                                    'WeChat Open Platform PC App ID',
                                  )}
                                          value={form.wechat_connect_open_app_id ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'wechat_connect_open_app_id'], $event.target.value)}} />
                                      </div>
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{localText("PC AppSecret", "PC App Secret")}</label>
                                        <input className="input font-mono text-sm"
                                          data-testid="wechat-connect-open-app-secret"
                                          type="password"
                                          placeholder={form.wechat_connect_open_app_secret_configured
                                    ? localText(
                                        '密钥已配置，留空以保留当前值。',
                                        'Secret configured. Leave empty to keep the current value.',
                                      )
                                    : localText(
                                        '微信开放平台 PC 应用 AppSecret',
                                        'WeChat Open Platform PC App Secret',
                                      )}
                                          value={form.wechat_connect_open_app_secret ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'wechat_connect_open_app_secret'], $event.target.value)}} />
                                      </div>
                                    </div> : null}
                                </div>
                                <div className="surface-subcard p-4">
                                  <div className="flex items-start justify-between gap-4">
                                    <div>
                                      <h3 className="font-medium text-gray-900 dark:text-white">{localText("公众号", "Official Account")}</h3>
                                      <p className="mt-1 text-sm surface-muted">
                                        {localText(
                                    "仅在微信内浏览器可用；非微信环境下会显示不可用。",
                                    "Only available inside the WeChat browser. It is shown as unavailable outside WeChat.",
                                  )}
                                      </p>
                                    </div>
                                    <Toggle modelValue={form.wechat_connect_mp_enabled}
                                      data-testid="wechat-connect-mp-enabled"
                                      onChange={handleWeChatMPEnabledChange} />
                                  </div>
                                  {form.wechat_connect_mp_enabled ? <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{localText("公众号 AppID", "Official Account App ID")}</label>
                                        <input className="input font-mono text-sm"
                                          data-testid="wechat-connect-mp-app-id"
                                          type="text"
                                          placeholder={localText(
                                    '公众号 AppID',
                                    'Official Account App ID',
                                  )}
                                          value={form.wechat_connect_mp_app_id ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'wechat_connect_mp_app_id'], $event.target.value)}} />
                                      </div>
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">
                                          {localText(
                                    "公众号 AppSecret",
                                    "Official Account App Secret",
                                  )}
                                        </label>
                                        <input className="input font-mono text-sm"
                                          data-testid="wechat-connect-mp-app-secret"
                                          type="password"
                                          placeholder={form.wechat_connect_mp_app_secret_configured
                                    ? localText(
                                        '密钥已配置，留空以保留当前值。',
                                        'Secret configured. Leave empty to keep the current value.',
                                      )
                                    : localText(
                                        '公众号 AppSecret',
                                        'Official Account App Secret',
                                      )}
                                          value={form.wechat_connect_mp_app_secret ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'wechat_connect_mp_app_secret'], $event.target.value)}} />
                                      </div>
                                    </div> : null}
                                </div>
                                <div className="surface-subcard p-4">
                                  <div className="flex items-start justify-between gap-4">
                                    <div>
                                      <h3 className="font-medium text-gray-900 dark:text-white">{localText("移动应用", "Mobile App")}</h3>
                                      <p className="mt-1 text-sm surface-muted">
                                        {localText(
                                    "原生移动端通过微信 SDK 唤起授权，网页端不会直接发起该流程。",
                                    "Native mobile clients start authorization through the WeChat SDK. The web UI does not launch this flow directly.",
                                  )}
                                      </p>
                                    </div>
                                    <Toggle modelValue={form.wechat_connect_mobile_enabled}
                                      data-testid="wechat-connect-mobile-enabled"
                                      onChange={handleWeChatMobileEnabledChange} />
                                  </div>
                                  {form.wechat_connect_mobile_enabled ? <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{localText("移动应用 AppID", "Mobile App ID")}</label>
                                        <input className="input font-mono text-sm"
                                          data-testid="wechat-connect-mobile-app-id"
                                          type="text"
                                          placeholder={localText(
                                    '移动应用 AppID',
                                    'Mobile App ID',
                                  )}
                                          value={form.wechat_connect_mobile_app_id ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'wechat_connect_mobile_app_id'], $event.target.value)}} />
                                      </div>
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{localText("移动应用 AppSecret", "Mobile App Secret")}</label>
                                        <input className="input font-mono text-sm"
                                          data-testid="wechat-connect-mobile-app-secret"
                                          type="password"
                                          placeholder={form.wechat_connect_mobile_app_secret_configured
                                    ? localText(
                                        '密钥已配置，留空以保留当前值。',
                                        'Secret configured. Leave empty to keep the current value.',
                                      )
                                    : localText(
                                        '移动应用 AppSecret',
                                        'Mobile App Secret',
                                      )}
                                          value={form.wechat_connect_mobile_app_secret ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'wechat_connect_mobile_app_secret'], $event.target.value)}} />
                                      </div>
                                    </div> : null}
                                </div>
                              </div>
                              {form.wechat_connect_open_enabled &&
                          (form.wechat_connect_mp_enabled ||
                            form.wechat_connect_mobile_enabled) ? <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-700 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-300">
                                  {localText(
                            "如果同时启用 PC 应用和公众号/移动应用，这些应用需要挂在同一个微信开放平台主体下，否则 UnionID 无法稳定归并账号。",
                            "When PC App is enabled together with Official Account or Mobile App, they should belong to the same WeChat Open Platform account so UnionID can merge identities reliably.",
                          )}
                                </div> : null}
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">
                                    {localText(
                                "浏览器回调地址",
                                "Browser Redirect URL",
                              )}
                                  </label>
                                  <input className="input font-mono text-sm"
                                    data-testid="wechat-connect-redirect-url"
                                    type="url"
                                    placeholder={t('admin.settings.wechatConnect.redirectUrlPlaceholder')}
                                    value={form.wechat_connect_redirect_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'wechat_connect_redirect_url'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">
                                    {localText(
                                "用于 PC 应用和公众号的网页回调。移动应用走原生 SDK 时不直接使用这个浏览器回调。",
                                "Used by PC App and Official Account browser callbacks. Native mobile SDK flows do not start from this browser callback directly.",
                              )}
                                  </p>
                                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                                    <button className="btn btn-secondary btn-sm w-fit" type="button" onClick={setAndCopyWeChatRedirectUrl}>{t("admin.settings.wechatConnect.generateAndCopy")}</button>
                                    {wechatRedirectUrlSuggestion ? <code className="select-all break-all rounded surface-inset px-2 py-1 font-mono text-xs surface-muted">{wechatRedirectUrlSuggestion}</code> : null}
                                  </div>
                                </div>
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.wechatConnect.frontendRedirectUrlLabel")}</label>
                                <input className="input font-mono text-sm"
                                  data-testid="wechat-connect-frontend-redirect-url"
                                  type="text"
                                  placeholder={t('admin.settings.wechatConnect.frontendRedirectUrlPlaceholder')}
                                  value={form.wechat_connect_frontend_redirect_url ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'wechat_connect_frontend_redirect_url'], $event.target.value)}} />
                                <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.wechatConnect.frontendRedirectUrlHint")}</p>
                              </div>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.dingtalk.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.dingtalk.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.dingtalk.enable")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.dingtalk.enableHint")}</p>
                            </div>
                            <Toggle modelValue={form.dingtalk_connect_enabled} onChange={(v: any) => { updatePath(['form', 'dingtalk_connect_enabled'], v)}} />
                          </div>
                          {form.dingtalk_connect_enabled ? <div className="border-t border-[var(--surface-edge)] pt-4">
                              <div className="grid grid-cols-1 gap-6">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.dingtalk.clientId")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.dingtalk.clientIdPlaceholder')}
                                    value={form.dingtalk_connect_client_id ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_client_id'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.dingtalk.clientIdHint")}</p>
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.dingtalk.clientSecret")}</label>
                                  <input className="input font-mono text-sm"
                                    type="password"
                                    placeholder={form.dingtalk_connect_client_secret_configured
                                ? t(
                                    'admin.settings.dingtalk.clientSecretConfiguredPlaceholder',
                                  )
                                : t('admin.settings.dingtalk.clientSecretPlaceholder')}
                                    value={form.dingtalk_connect_client_secret ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_client_secret'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">
                                    {form.dingtalk_connect_client_secret_configured
                                ? t(
                                    "admin.settings.dingtalk.clientSecretConfiguredHint",
                                  )
                                : t("admin.settings.dingtalk.clientSecretHint")}
                                  </p>
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.dingtalk.redirectUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.dingtalk.redirectUrlPlaceholder')}
                                    value={form.dingtalk_connect_redirect_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_redirect_url'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.dingtalk.redirectUrlHint")}</p>
                                </div>
                                <div className="border-t border-[var(--surface-edge)] pt-4">
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.dingtalk.corpPolicy.label")}</label>
                                  <p className="mb-3 text-xs surface-muted">{t("admin.settings.dingtalk.corpPolicy.hint")}</p>
                                  <div className="space-y-2">
                                    <label className="flex cursor-pointer items-center gap-3">
                                      <input className="h-4 w-4 text-primary-600"
                                        type="radio"
                                        value="none"
                                        checked={(form.dingtalk_connect_corp_restriction_policy === "none")}
                                        onChange={() => { updatePath(['form', 'dingtalk_connect_corp_restriction_policy'], "none")}} />
                                      <span className="text-sm surface-muted">{t("admin.settings.dingtalk.corpPolicy.none")}</span>
                                    </label>
                                    <label className="flex cursor-pointer items-center gap-3">
                                      <input className="h-4 w-4 text-primary-600"
                                        type="radio"
                                        value="internal_only"
                                        checked={(form.dingtalk_connect_corp_restriction_policy === "internal_only")}
                                        onChange={() => { updatePath(['form', 'dingtalk_connect_corp_restriction_policy'], "internal_only")}} />
                                      <span className="text-sm surface-muted">{t("admin.settings.dingtalk.corpPolicy.internalOnly")}</span>
                                    </label>
                                  </div>
                                </div>
                                {form.dingtalk_connect_corp_restriction_policy === 'internal_only' ? <div className="flex items-center justify-between pt-4 border-t border-[var(--surface-edge)]">
                                    <div>
                                      <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.dingtalk.bypassRegistration")}</label>
                                      <p className="text-sm surface-muted">{t("admin.settings.dingtalk.bypassRegistrationHint")}</p>
                                    </div>
                                    <Toggle modelValue={form.dingtalk_connect_bypass_registration}
                                      onChange={(v: any) => { updatePath(['form', 'dingtalk_connect_bypass_registration'], v)}} />
                                  </div> : null}
                                {form.dingtalk_connect_corp_restriction_policy === 'internal_only' ? <div className="pt-4 border-t border-[var(--surface-edge)] space-y-2">
                                    <div className="flex items-center justify-between">
                                      <div>
                                        <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.dingtalk.syncDisplayName")}</label>
                                        <p className="text-sm surface-muted">{t("admin.settings.dingtalk.syncDisplayNameHint")}</p>
                                      </div>
                                      <Toggle modelValue={form.dingtalk_connect_sync_display_name}
                                        onChange={(v: any) => { updatePath(['form', 'dingtalk_connect_sync_display_name'], v)}} />
                                    </div>
                                    {form.dingtalk_connect_sync_display_name ? <div className="space-y-2">
                                        <div className="flex items-center gap-2">
                                          <label className="text-sm whitespace-nowrap min-w-[5rem] surface-muted">{t("admin.settings.dingtalk.syncDisplayNameTarget")}</label>
                                          <input className="input text-sm flex-1 max-w-xs"
                                            type="text"
                                            placeholder="dingtalk_name"
                                            value={form.dingtalk_connect_sync_display_name_attr_key ?? ''}
                                            onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_sync_display_name_attr_key'], $event.target.value)}} />
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <label className="text-sm whitespace-nowrap min-w-[5rem] surface-muted">{t("admin.settings.dingtalk.syncAttrDisplayName")}</label>
                                          <input className="input text-sm flex-1 max-w-xs"
                                            type="text"
                                            placeholder={localText('钉钉姓名', 'DingTalk Name')}
                                            value={form.dingtalk_connect_sync_display_name_attr_name ?? ''}
                                            onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_sync_display_name_attr_name'], $event.target.value)}} />
                                        </div>
                                      </div> : null}
                                    {form.dingtalk_connect_sync_display_name ? <p className="text-xs surface-muted">{t("admin.settings.dingtalk.syncDisplayNameTargetHint")}</p> : null}
                                  </div> : null}
                                {form.dingtalk_connect_corp_restriction_policy === 'internal_only' ? <div className="pt-4 border-t border-[var(--surface-edge)] space-y-2">
                                    <div className="flex items-center justify-between">
                                      <div>
                                        <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.dingtalk.syncCorpEmail")}</label>
                                        <p className="text-sm surface-muted">{t("admin.settings.dingtalk.syncCorpEmailHint")}</p>
                                        <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{t("admin.settings.dingtalk.syncCorpEmailPermissionHint")}</p>
                                      </div>
                                      <Toggle modelValue={form.dingtalk_connect_sync_corp_email} onChange={(v: any) => { updatePath(['form', 'dingtalk_connect_sync_corp_email'], v)}} />
                                    </div>
                                    {form.dingtalk_connect_sync_corp_email ? <div className="space-y-2">
                                        <div className="flex items-center gap-2">
                                          <label className="text-sm whitespace-nowrap min-w-[5rem] surface-muted">{t("admin.settings.dingtalk.syncCorpEmailTarget")}</label>
                                          <input className="input text-sm flex-1 max-w-xs"
                                            type="text"
                                            placeholder="dingtalk_email"
                                            value={form.dingtalk_connect_sync_corp_email_attr_key ?? ''}
                                            onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_sync_corp_email_attr_key'], $event.target.value)}} />
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <label className="text-sm whitespace-nowrap min-w-[5rem] surface-muted">{t("admin.settings.dingtalk.syncAttrDisplayName")}</label>
                                          <input className="input text-sm flex-1 max-w-xs"
                                            type="text"
                                            placeholder={localText('钉钉企业邮箱', 'DingTalk Corporate Email')}
                                            value={form.dingtalk_connect_sync_corp_email_attr_name ?? ''}
                                            onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_sync_corp_email_attr_name'], $event.target.value)}} />
                                        </div>
                                      </div> : null}
                                    {form.dingtalk_connect_sync_corp_email ? <p className="text-xs surface-muted">{t("admin.settings.dingtalk.syncCorpEmailTargetHint")}</p> : null}
                                  </div> : null}
                                {form.dingtalk_connect_corp_restriction_policy === 'internal_only' ? <div className="pt-4 border-t border-[var(--surface-edge)] space-y-2">
                                    <div className="flex items-center justify-between">
                                      <div>
                                        <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.dingtalk.syncDept")}</label>
                                        <p className="text-sm surface-muted">{t("admin.settings.dingtalk.syncDeptHint")}</p>
                                        <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{t("admin.settings.dingtalk.syncDeptPermissionHint")}</p>
                                      </div>
                                      <Toggle modelValue={form.dingtalk_connect_sync_dept} onChange={(v: any) => { updatePath(['form', 'dingtalk_connect_sync_dept'], v)}} />
                                    </div>
                                    {form.dingtalk_connect_sync_dept ? <div className="space-y-2">
                                        <div className="flex items-center gap-2">
                                          <label className="text-sm whitespace-nowrap min-w-[5rem] surface-muted">{t("admin.settings.dingtalk.syncDeptTarget")}</label>
                                          <input className="input text-sm flex-1 max-w-xs"
                                            type="text"
                                            placeholder="dingtalk_department"
                                            value={form.dingtalk_connect_sync_dept_attr_key ?? ''}
                                            onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_sync_dept_attr_key'], $event.target.value)}} />
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <label className="text-sm whitespace-nowrap min-w-[5rem] surface-muted">{t("admin.settings.dingtalk.syncAttrDisplayName")}</label>
                                          <input className="input text-sm flex-1 max-w-xs"
                                            type="text"
                                            placeholder={localText('钉钉部门', 'DingTalk Department')}
                                            value={form.dingtalk_connect_sync_dept_attr_name ?? ''}
                                            onChange={($event: any) => { updatePath(['form', 'dingtalk_connect_sync_dept_attr_name'], $event.target.value)}} />
                                        </div>
                                      </div> : null}
                                    {form.dingtalk_connect_sync_dept ? <p className="text-xs surface-muted">{t("admin.settings.dingtalk.syncDeptTargetHint")}</p> : null}
                                  </div> : null}
                              </div>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.oidc.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.oidc.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.oidc.enable")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.oidc.enableHint")}</p>
                            </div>
                            <Toggle modelValue={form.oidc_connect_enabled} onChange={(v: any) => { updatePath(['form', 'oidc_connect_enabled'], v)}} />
                          </div>
                          {form.oidc_connect_enabled ? <div className="space-y-6 border-t border-[var(--surface-edge)] pt-4">
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.providerName")}</label>
                                  <input className="input"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.providerNamePlaceholder')}
                                    value={form.oidc_connect_provider_name ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_provider_name'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.clientId")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.clientIdPlaceholder')}
                                    value={form.oidc_connect_client_id ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_client_id'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.clientSecret")}</label>
                                  <input className="input font-mono text-sm"
                                    type="password"
                                    placeholder={form.oidc_connect_client_secret_configured
                                ? t(
                                    'admin.settings.oidc.clientSecretConfiguredPlaceholder',
                                  )
                                : t('admin.settings.oidc.clientSecretPlaceholder')}
                                    value={form.oidc_connect_client_secret ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_client_secret'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">
                                    {form.oidc_connect_client_secret_configured
                                ? t("admin.settings.oidc.clientSecretConfiguredHint")
                                : t("admin.settings.oidc.clientSecretHint")}
                                  </p>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.issuerUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.issuerUrlPlaceholder')}
                                    value={form.oidc_connect_issuer_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_issuer_url'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.discoveryUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.discoveryUrlPlaceholder')}
                                    value={form.oidc_connect_discovery_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_discovery_url'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.authorizeUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.authorizeUrlPlaceholder')}
                                    value={form.oidc_connect_authorize_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_authorize_url'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.tokenUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.tokenUrlPlaceholder')}
                                    value={form.oidc_connect_token_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_token_url'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.userinfoUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.userinfoUrlPlaceholder')}
                                    value={form.oidc_connect_userinfo_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_userinfo_url'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.jwksUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.jwksUrlPlaceholder')}
                                    value={form.oidc_connect_jwks_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_jwks_url'], $event.target.value)}} />
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.scopes")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.scopesPlaceholder')}
                                    value={form.oidc_connect_scopes ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_scopes'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.oidc.scopesHint")}</p>
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.redirectUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.oidc.redirectUrlPlaceholder')}
                                    value={form.oidc_connect_redirect_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_redirect_url'], $event.target.value)}} />
                                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                                    <button className="btn btn-secondary btn-sm w-fit" type="button" onClick={setAndCopyOIDCRedirectUrl}>{t("admin.settings.oidc.quickSetCopy")}</button>
                                    {oidcRedirectUrlSuggestion ? <code className="select-all break-all rounded surface-inset px-2 py-1 font-mono text-xs surface-muted">{oidcRedirectUrlSuggestion}</code> : null}
                                  </div>
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.oidc.redirectUrlHint")}</p>
                                </div>
                                <div className="lg:col-span-2">
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.frontendRedirectUrl")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.frontendRedirectUrlPlaceholder')}
                                    value={form.oidc_connect_frontend_redirect_url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_frontend_redirect_url'], $event.target.value)}} />
                                  <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.oidc.frontendRedirectUrlHint")}</p>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.tokenAuthMethod")}</label>
                                  <Select triggerClass="font-mono text-sm"
                                    searchable={false}
                                    options={[{ value: 'client_secret_post', label: 'client_secret_post' }, { value: 'client_secret_basic', label: 'client_secret_basic' }, { value: 'none', label: 'none' }]}
                                    value={form.oidc_connect_token_auth_method}
                                    onChange={(v: any) => { updatePath(['form', 'oidc_connect_token_auth_method'], v)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.clockSkewSeconds")}</label>
                                  <input className="input"
                                    type="number"
                                    min="0"
                                    max="600"
                                    value={form.oidc_connect_clock_skew_seconds ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_clock_skew_seconds'], Number($event.target.value))}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.allowedSigningAlgs")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.allowedSigningAlgsPlaceholder')}
                                    value={form.oidc_connect_allowed_signing_algs ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_allowed_signing_algs'], $event.target.value)}} />
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                                <div className="flex items-center justify-between rounded border border-[var(--surface-edge)] px-4 py-3">
                                  <div>
                                    <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.oidc.usePkce")}</label>
                                  </div>
                                  <Toggle data-testid="oidc-connect-use-pkce"
                                    modelValue={form.oidc_connect_use_pkce}
                                    onChange={(v: any) => { updatePath(['form', 'oidc_connect_use_pkce'], v)}} />
                                </div>
                                <div className="flex items-center justify-between rounded border border-[var(--surface-edge)] px-4 py-3">
                                  <div>
                                    <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.oidc.validateIdToken")}</label>
                                  </div>
                                  <Toggle data-testid="oidc-connect-validate-id-token"
                                    modelValue={form.oidc_connect_validate_id_token}
                                    onChange={(v: any) => { updatePath(['form', 'oidc_connect_validate_id_token'], v)}} />
                                </div>
                                <div className="flex items-center justify-between rounded border border-[var(--surface-edge)] px-4 py-3">
                                  <div>
                                    <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.oidc.requireEmailVerified")}</label>
                                  </div>
                                  <Toggle modelValue={form.oidc_connect_require_email_verified}
                                    onChange={(v: any) => { updatePath(['form', 'oidc_connect_require_email_verified'], v)}} />
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.userinfoEmailPath")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.userinfoEmailPathPlaceholder')}
                                    value={form.oidc_connect_userinfo_email_path ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_userinfo_email_path'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.userinfoIdPath")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.userinfoIdPathPlaceholder')}
                                    value={form.oidc_connect_userinfo_id_path ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_userinfo_id_path'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.oidc.userinfoUsernamePath")}</label>
                                  <input className="input font-mono text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.oidc.userinfoUsernamePathPlaceholder')}
                                    value={form.oidc_connect_userinfo_username_path ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'oidc_connect_userinfo_username_path'], $event.target.value)}} />
                                </div>
                              </div>
                            </div> : null}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'users') ? undefined : 'none' })}>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.defaults.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.defaults.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-6">
                          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.defaults.defaultBalance")}</label>
                              <input className="input"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                value={form.default_balance ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'default_balance'], Number($event.target.value))}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.defaults.defaultBalanceHint")}</p>
                            </div>
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.defaults.defaultConcurrency")}</label>
                              <input className="input"
                                type="number"
                                min="1"
                                placeholder="1"
                                value={form.default_concurrency ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'default_concurrency'], Number($event.target.value))}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.defaults.defaultConcurrencyHint")}</p>
                            </div>
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.defaults.defaultUserRpmLimit")}</label>
                              <input className="input"
                                type="number"
                                min="0"
                                step="1"
                                placeholder="0"
                                value={form.default_user_rpm_limit ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'default_user_rpm_limit'], Number($event.target.value))}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.defaults.defaultUserRpmLimitHint")}</p>
                            </div>
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.defaults.asyncImageUserImagesPerMinute")}</label>
                              <input className="input"
                                type="number"
                                min="0"
                                step="1"
                                placeholder="0"
                                value={form.async_image_user_images_per_minute ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'async_image_user_images_per_minute'], Number($event.target.value))}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.defaults.asyncImageUserImagesPerMinuteHint")}</p>
                            </div>
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4">
                            <div className="mb-3 flex items-center justify-between">
                              <div>
                                <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.defaults.defaultSubscriptions")}</label>
                                <p className="text-sm surface-muted">{t("admin.settings.defaults.defaultSubscriptionsHint")}</p>
                              </div>
                              <button className="btn btn-secondary btn-sm"
                                type="button"
                                onClick={addDefaultSubscription}
                                disabled={subscriptionGroups.length === 0}>{t("admin.settings.defaults.addDefaultSubscription")}</button>
                            </div>
                            {form.default_subscriptions.length === 0 ? <div className="rounded border border-dashed border-[var(--surface-edge)] px-4 py-3 text-sm surface-muted">{t("admin.settings.defaults.defaultSubscriptionsEmpty")}</div> : <div className="space-y-3">
                                {((form.default_subscriptions) || []).map((item, index) => (<div className="grid grid-cols-1 gap-3 rounded border border-[var(--surface-edge)] p-3 md:grid-cols-[1fr_160px_auto]"
                                    key={`default-sub-${index}`}>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.defaults.subscriptionGroup")}</label>
                                      <Select className="default-sub-group-select"
                                        options={defaultSubscriptionGroupOptions}
                                        placeholder={t('admin.settings.defaults.subscriptionGroup')}
                                        value={item.group_id}
                                        onChange={(v: any) => { updatePath(['form', 'default_subscriptions', index, 'group_id'], v)}}
                                        renderSelected={(option: any) => (<Fragment>{option ? <GroupBadge name={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).label}
                                              platform={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).platform}
                                              subscriptionType={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).subscriptionType}
                                              rateMultiplier={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).rate} /> : <span className="surface-muted">{t("admin.settings.defaults.subscriptionGroup")}</span>}</Fragment>)}
                                        renderOption={(option: any, selected: boolean) => (<Fragment><GroupOptionItem name={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).label}
                                            platform={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).platform}
                                            subscriptionType={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).subscriptionType}
                                            rateMultiplier={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).rate}
                                            description={(
                                      option as unknown as DefaultSubscriptionGroupOption
                                    ).description}
                                            selected={selected} /></Fragment>)} />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.defaults.subscriptionValidityDays")}</label>
                                      <input className="input h-[42px]"
                                        type="number"
                                        min="1"
                                        max="36500"
                                        value={item.validity_days ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'default_subscriptions', index, 'validity_days'], Number($event.target.value))}} />
                                    </div>
                                    <div className="flex items-end">
                                      <button className="btn btn-secondary default-sub-delete-btn w-full text-red-600 hover:text-red-700 dark:text-red-400"
                                        type="button"
                                        onClick={() => removeDefaultSubscription(index)}>{t("common.delete")}</button>
                                    </div>
                                  </div>))}
                              </div>}
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4">
                            <div className="mb-3">
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.defaults.defaultPlatformQuotas")}</label>
                              <p className="mt-1 text-sm surface-muted">{t("admin.settings.defaults.defaultPlatformQuotasHint")}</p>
                              <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">{t("admin.settings.defaults.platformQuotaNotice")}</p>
                            </div>
                            <div className="record-table-scroll table-container platform-quota-scroll overflow-x-auto">
                              <table className="record-table table platform-quota-table min-w-full">
                                <thead>
                                  <tr className="text-left text-xs surface-muted">
                                    <th>{t("admin.settings.platformQuota.platform")}</th>
                                    <th>{t("admin.settings.platformQuota.daily")}</th>
                                    <th>{t("admin.settings.platformQuota.weekly")}</th>
                                    <th>{t("admin.settings.platformQuota.monthly")}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {((platformQuotaRows(form.default_platform_quotas)) || []).map((p) => (<tr className="align-middle" key={p}>
                                      <td data-label=""><span className="font-mono text-xs surface-muted">{p}</span></td>
                                      <td data-label={t("admin.settings.platformQuota.daily")}>
                                        <input className="input h-8 w-28 text-sm"
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          placeholder={t('admin.settings.platformQuota.placeholder')}
                                          value={form.default_platform_quotas[p]!.daily ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'default_platform_quotas', p, 'daily'], Number($event.target.value))}} />
                                      </td>
                                      <td data-label={t("admin.settings.platformQuota.weekly")}>
                                        <input className="input h-8 w-28 text-sm"
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          placeholder={t('admin.settings.platformQuota.placeholder')}
                                          value={form.default_platform_quotas[p]!.weekly ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'default_platform_quotas', p, 'weekly'], Number($event.target.value))}} />
                                      </td>
                                      <td data-label={t("admin.settings.platformQuota.monthly")}>
                                        <input className="input h-8 w-28 text-sm"
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          placeholder={t('admin.settings.platformQuota.placeholder')}
                                          value={form.default_platform_quotas[p]!.monthly ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'default_platform_quotas', p, 'monthly'], Number($event.target.value))}} />
                                      </td>
                                    </tr>))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.authSourceDefaults.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.authSourceDefaults.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-6">
                          <div className="flex items-center justify-between rounded border border-[var(--surface-edge)] px-4 py-3">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.authSourceDefaults.requireEmailLabel")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.authSourceDefaults.requireEmailHint")}</p>
                            </div>
                            <Toggle modelValue={form.force_email_on_third_party_signup}
                              onChange={(v: any) => { updatePath(['form', 'force_email_on_third_party_signup'], v)}} />
                          </div>
                          <div className="space-y-4">
                            {((authSourceDefaultsMeta) || []).map((authSource) => (<div className="surface-subcard p-4" key={authSource.source}>
                                <div className="flex items-center justify-between gap-4">
                                  <div>
                                    <div className="font-medium text-gray-900 dark:text-white">{authSource.title}</div>
                                    <p className="mt-1 text-sm surface-muted">{authSource.description}</p>
                                  </div>
                                  <Toggle data-testid={`auth-source-${authSource.source}-enabled`}
                                    modelValue={authSourceDefaults[authSource.source].grant_on_signup}
                                    onChange={(v: any) => { updatePath(['authSourceDefaults', authSource.source, 'grant_on_signup'], v)}} />
                                </div>
                                {authSourceDefaults[authSource.source].grant_on_signup ? <div className="mt-4 space-y-4 border-t border-[var(--surface-edge)] pt-4"
                                    data-testid={`auth-source-${authSource.source}-panel`}>
                                    <p className="text-sm surface-muted">{t("admin.settings.authSourceDefaults.enabledHint")}</p>
                                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.defaults.defaultBalance")}</label>
                                        <input className="input"
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          placeholder="0.00"
                                          value={authSourceDefaults[authSource.source].balance ?? ''}
                                          onChange={($event: any) => { updatePath(['authSourceDefaults', authSource.source, 'balance'], Number($event.target.value))}} />
                                      </div>
                                      <div>
                                        <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.defaults.defaultConcurrency")}</label>
                                        <input className="input"
                                          type="number"
                                          min="1"
                                          placeholder="5"
                                          value={authSourceDefaults[authSource.source].concurrency ?? ''}
                                          onChange={($event: any) => { updatePath(['authSourceDefaults', authSource.source, 'concurrency'], Number($event.target.value))}} />
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between rounded border border-[var(--surface-edge)] px-4 py-3">
                                      <div>
                                        <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.authSourceDefaults.grantOnFirstBindLabel")}</label>
                                        <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.authSourceDefaults.grantOnFirstBindHint")}</p>
                                      </div>
                                      <Toggle modelValue={authSourceDefaults[authSource.source]
                                  .grant_on_first_bind}
                                        onChange={(v: any) => { updatePath(['authSourceDefaults', authSource.source, 'grant_on_first_bind'], v)}} />
                                    </div>
                                    <div className="mb-3 flex items-center justify-between">
                                      <div>
                                        <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.authSourceDefaults.defaultSubscriptionsLabel")}</label>
                                        <p className="text-sm surface-muted">{t("admin.settings.authSourceDefaults.defaultSubscriptionsHint")}</p>
                                      </div>
                                      <button className="btn btn-secondary btn-sm"
                                        type="button"
                                        onClick={() => addAuthSourceDefaultSubscription(authSource.source)}
                                        disabled={subscriptionGroups.length === 0}>{t("admin.settings.defaults.addDefaultSubscription")}</button>
                                    </div>
                                    {authSourceDefaults[authSource.source].subscriptions
                                .length === 0 ? <div className="rounded border border-dashed border-[var(--surface-edge)] px-4 py-3 text-sm surface-muted">{t("admin.settings.authSourceDefaults.noSourceSubscriptions")}</div> : <div className="space-y-3">
                                        {((authSourceDefaults[
                                authSource.source
                              ].subscriptions) || []).map((item, index) => (<div className="grid grid-cols-1 gap-3 rounded border border-[var(--surface-edge)] p-3 md:grid-cols-[1fr_160px_auto]"
                                            key={`${authSource.source}-sub-${index}`}>
                                            <div>
                                              <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.defaults.subscriptionGroup")}</label>
                                              <Select className="default-sub-group-select"
                                                options={defaultSubscriptionGroupOptions}
                                                placeholder={t('admin.settings.defaults.subscriptionGroup')}
                                                value={item.group_id}
                                                onChange={(v: any) => { item.group_id = v }}
                                                renderSelected={(option: any) => (<Fragment>{option ? <GroupBadge name={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).label}
                                                      platform={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).platform}
                                                      subscriptionType={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).subscriptionType}
                                                      rateMultiplier={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).rate} /> : <span className="surface-muted">{t("admin.settings.defaults.subscriptionGroup")}</span>}</Fragment>)}
                                                renderOption={(option: any, selected: boolean) => (<Fragment><GroupOptionItem name={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).label}
                                                    platform={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).platform}
                                                    subscriptionType={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).subscriptionType}
                                                    rateMultiplier={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).rate}
                                                    description={(
                                          option as unknown as DefaultSubscriptionGroupOption
                                        ).description}
                                                    selected={selected} /></Fragment>)} />
                                            </div>
                                            <div>
                                              <label className="mb-1 block text-xs font-medium surface-muted">
                                                {t(
                                      "admin.settings.defaults.subscriptionValidityDays",
                                    )}
                                              </label>
                                              <input className="input h-[42px]"
                                                type="number"
                                                min="1"
                                                max="36500"
                                                value={item.validity_days ?? ''}
                                                onChange={($event: any) => { item.validity_days = Number($event.target.value) }} />
                                            </div>
                                            <div className="flex items-end">
                                              <button className="btn btn-secondary w-full text-red-600 hover:text-red-700 dark:text-red-400"
                                                type="button"
                                                onClick={() => removeAuthSourceDefaultSubscription(
                                      authSource.source,
                                      index,
                                    )}>{t("common.delete")}</button>
                                            </div>
                                          </div>))}
                                      </div>}
                                    <div className="border-t border-[var(--surface-edge)] pt-4">
                                      <div className="mb-3">
                                        <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.authSourceDefaults.platformQuotasOverride")}</label>
                                        <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.authSourceDefaults.platformQuotasOverrideHint")}</p>
                                      </div>
                                      <div className="record-table-scroll table-container platform-quota-scroll overflow-x-auto">
                                        <table className="record-table table platform-quota-table min-w-full">
                                          <thead>
                                            <tr className="text-left text-xs surface-muted">
                                              <th>{t("admin.settings.platformQuota.platform")}</th>
                                              <th>{t("admin.settings.platformQuota.daily")}</th>
                                              <th>{t("admin.settings.platformQuota.weekly")}</th>
                                              <th>{t("admin.settings.platformQuota.monthly")}</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {((platformQuotaRows(authSourceDefaults[authSource.source].platform_quotas)) || []).map((p) => (<tr className="align-middle" key={`${authSource.source}-pq-${p}`}>
                                                <td data-label=""><span className="font-mono text-xs surface-muted">{p}</span></td>
                                                <td data-label={t("admin.settings.platformQuota.daily")}>
                                                  <input className="input h-8 w-28 text-sm"
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    placeholder={t('admin.settings.platformQuota.placeholder')}
                                                    value={authSourceDefaults[authSource.source].platform_quotas[p]!.daily ?? ''}
                                                    onChange={($event: any) => { updatePath(['authSourceDefaults', authSource.source, 'platform_quotas', p, 'daily'], Number($event.target.value))}} />
                                                </td>
                                                <td data-label={t("admin.settings.platformQuota.weekly")}>
                                                  <input className="input h-8 w-28 text-sm"
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    placeholder={t('admin.settings.platformQuota.placeholder')}
                                                    value={authSourceDefaults[authSource.source].platform_quotas[p]!.weekly ?? ''}
                                                    onChange={($event: any) => { updatePath(['authSourceDefaults', authSource.source, 'platform_quotas', p, 'weekly'], Number($event.target.value))}} />
                                                </td>
                                                <td data-label={t("admin.settings.platformQuota.monthly")}>
                                                  <input className="input h-8 w-28 text-sm"
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    placeholder={t('admin.settings.platformQuota.placeholder')}
                                                    value={authSourceDefaults[authSource.source].platform_quotas[p]!.monthly ?? ''}
                                                    onChange={($event: any) => { updatePath(['authSourceDefaults', authSource.source, 'platform_quotas', p, 'monthly'], Number($event.target.value))}} />
                                                </td>
                                              </tr>))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  </div> : null}
                              </div>))}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'gateway') ? undefined : 'none' })}>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.claudeCode.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.claudeCode.description")}</p>
                          </div>
                        </div>
                        <div className="section-body">
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.claudeCode.minVersion")}</label>
                            <input className="input max-w-xs font-mono text-sm"
                              type="text"
                              placeholder={t('admin.settings.claudeCode.minVersionPlaceholder')}
                              value={form.min_claude_code_version ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'min_claude_code_version'], $event.target.value)}} />
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.claudeCode.minVersionHint")}</p>
                          </div>
                          <div className="mt-4">
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.claudeCode.maxVersion")}</label>
                            <input className="input max-w-xs font-mono text-sm"
                              type="text"
                              placeholder={t('admin.settings.claudeCode.maxVersionPlaceholder')}
                              value={form.max_claude_code_version ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'max_claude_code_version'], $event.target.value)}} />
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.claudeCode.maxVersionHint")}</p>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.gatewayForwarding.codexHardeningTitle")}</h2>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          <div>
                            <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t("admin.settings.gatewayForwarding.codexClientRestrictionTitle")}</h3>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.gatewayForwarding.codexHardeningDesc")}</p>
                          </div>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.minCodexVersion")}</label>
                              <input className="input w-full font-mono text-sm"
                                type="text"
                                placeholder={t(
                                'admin.settings.gatewayForwarding.minCodexVersionPlaceholder',
                              )}
                                value={form.min_codex_version ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'min_codex_version'], $event.target.value)}} />
                            </div>
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.maxCodexVersion")}</label>
                              <input className="input w-full font-mono text-sm"
                                type="text"
                                placeholder={t(
                                'admin.settings.gatewayForwarding.maxCodexVersionPlaceholder',
                              )}
                                value={form.max_codex_version ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'max_codex_version'], $event.target.value)}} />
                            </div>
                          </div>
                          <p className="text-xs surface-muted">{t("admin.settings.gatewayForwarding.codexVersionHint")}</p>
                          <div>
                            <label className="block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.codexFingerprintSignals")}</label>
                            <p className="mb-2 mt-1 text-xs surface-muted">{t("admin.settings.gatewayForwarding.codexFingerprintSignalsDesc")}</p>
                            {((codexFingerprintRows) || []).map((row, i) => (<div className="mb-2 grid min-w-0 grid-cols-1 items-center gap-2 sm:flex" key={`codex-fp-${i}`}>
                                <Select className="w-full min-w-0 sm:w-40 sm:shrink-0"
                                  triggerClass="text-sm"
                                  searchable={false}
                                  options={[{ value: 'header_exact', label: t('admin.settings.gatewayForwarding.codexFpTypeHeaderExact') }, { value: 'header_prefix', label: t('admin.settings.gatewayForwarding.codexFpTypeHeaderPrefix') }, { value: 'body_path', label: t('admin.settings.gatewayForwarding.codexFpTypeBodyPath') }]}
                                  value={row.type}
                                  onChange={(v: any) => { updatePath(['codexFingerprintRows', i, 'type'], v)}} />
                                <input className="input min-w-0 flex-1 font-mono text-sm"
                                  type="text"
                                  placeholder={t('admin.settings.gatewayForwarding.codexFpMatchPlaceholder')}
                                  value={row.match ?? ''}
                                  onChange={($event: any) => { updatePath(['codexFingerprintRows', i, 'match'], $event.target.value)}} />
                                <label className="flex shrink-0 items-center gap-1 text-xs surface-muted">
                                  <input type="checkbox"
                                    checked={Boolean(row.required)}
                                    onChange={($event: any) => { updatePath(['codexFingerprintRows', i, 'required'], $event.target.checked as any)}} />
                                  {" "}
                                  {t("admin.settings.gatewayForwarding.codexFpRequired")}
                                </label>
                                <button className="btn btn-secondary btn-sm shrink-0 text-red-600 hover:text-red-700 dark:text-red-400"
                                  type="button"
                                  onClick={() => removeCodexFingerprintRow(i)}>{t("admin.settings.gatewayForwarding.codexRemoveRow")}</button>
                              </div>))}
                            <button className="btn btn-secondary btn-sm" type="button" onClick={addCodexFingerprintRow}>{t("admin.settings.gatewayForwarding.codexAddRow")}</button>
                            {codexFingerprintNoRequired ? <p className="mt-2 text-xs text-amber-600 dark:text-amber-500">{t("admin.settings.gatewayForwarding.codexFingerprintNoRequiredWarn")}</p> : null}
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="pr-4">
                              <label className="block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.codexAllowAppServer")}</label>
                              <p className="mt-1 text-xs surface-muted">{t("admin.settings.gatewayForwarding.codexAllowAppServerDesc")}</p>
                            </div>
                            <Toggle modelValue={form.codex_cli_only_allow_app_server_clients}
                              onChange={(v: any) => { updatePath(['form', 'codex_cli_only_allow_app_server_clients'], v)}} />
                          </div>
                          <div>
                            <label className="block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.codexBlacklist")}</label>
                            <p className="mb-2 mt-1 text-xs surface-muted">{t("admin.settings.gatewayForwarding.codexBlacklistDesc")}</p>
                            {((codexBlacklistRows) || []).map((row, i) => (<div className="mb-2 grid min-w-0 grid-cols-1 gap-2 sm:flex" key={`codex-bl-${i}`}>
                                <input className="input min-w-0 font-mono text-sm sm:w-1/3"
                                  type="text"
                                  placeholder={t(
                                'admin.settings.gatewayForwarding.codexOriginatorPlaceholder',
                              )}
                                  value={row.originator ?? ''}
                                  onChange={($event: any) => { updatePath(['codexBlacklistRows', i, 'originator'], $event.target.value)}} />
                                <input className="input min-w-0 flex-1 font-mono text-sm"
                                  type="text"
                                  placeholder={t(
                                'admin.settings.gatewayForwarding.codexUaContainsPlaceholder',
                              )}
                                  value={row.uaContains ?? ''}
                                  onChange={($event: any) => { updatePath(['codexBlacklistRows', i, 'uaContains'], $event.target.value)}} />
                                <button className="btn btn-secondary btn-sm shrink-0 text-red-600 hover:text-red-700 dark:text-red-400"
                                  type="button"
                                  onClick={() => removeCodexBlacklistRow(i)}>{t("admin.settings.gatewayForwarding.codexRemoveRow")}</button>
                              </div>))}
                            <button className="btn btn-secondary btn-sm" type="button" onClick={addCodexBlacklistRow}>{t("admin.settings.gatewayForwarding.codexAddRow")}</button>
                          </div>
                          <div>
                            <label className="block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.codexWhitelist")}</label>
                            <p className="mb-2 mt-1 text-xs surface-muted">{t("admin.settings.gatewayForwarding.codexWhitelistDesc")}</p>
                            {((codexWhitelistRows) || []).map((row, i) => (<div className="mb-2 grid min-w-0 grid-cols-1 gap-2 sm:flex" key={`codex-wl-${i}`}>
                                <input className="input min-w-0 font-mono text-sm sm:w-1/3"
                                  type="text"
                                  placeholder={t(
                                'admin.settings.gatewayForwarding.codexOriginatorPlaceholder',
                              )}
                                  value={row.originator ?? ''}
                                  onChange={($event: any) => { updatePath(['codexWhitelistRows', i, 'originator'], $event.target.value)}} />
                                <input className="input min-w-0 flex-1 font-mono text-sm"
                                  type="text"
                                  placeholder={t(
                                'admin.settings.gatewayForwarding.codexUaContainsPlaceholder',
                              )}
                                  value={row.uaContains ?? ''}
                                  onChange={($event: any) => { updatePath(['codexWhitelistRows', i, 'uaContains'], $event.target.value)}} />
                                <label className="flex shrink-0 items-center gap-1 text-xs surface-muted"
                                  title={t('admin.settings.gatewayForwarding.codexWhitelistSkipFingerprintTooltip')}>
                                  <input type="checkbox"
                                    checked={Boolean(row.skipEngineFingerprint)}
                                    onChange={($event: any) => { updatePath(['codexWhitelistRows', i, 'skipEngineFingerprint'], $event.target.checked as any)}} />
                                  {" "}
                                  {t("admin.settings.gatewayForwarding.codexWhitelistSkipFingerprint")}
                                </label>
                                <button className="btn btn-secondary btn-sm shrink-0 text-red-600 hover:text-red-700 dark:text-red-400"
                                  type="button"
                                  onClick={() => removeCodexWhitelistRow(i)}>{t("admin.settings.gatewayForwarding.codexRemoveRow")}</button>
                              </div>))}
                            <button className="btn btn-secondary btn-sm" type="button" onClick={addCodexWhitelistRow}>{t("admin.settings.gatewayForwarding.codexAddRow")}</button>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell" data-testid="ollama-cloud-usage-global-settings">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.ollamaCloudUsage.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.ollamaCloudUsage.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          {ollamaCloudUsageLoading ? <div className="flex items-center gap-2 surface-muted">
                              <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
                              {" "}
                              {t("common.loading")}
                            </div> : <Fragment><div className="flex items-center justify-between gap-4">
                                <div>
                                  <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.ollamaCloudUsage.enabled")}</label>
                                  <p className="text-sm surface-muted">{t("admin.settings.ollamaCloudUsage.enabledHint")}</p>
                                </div>
                                <Toggle aria-label={t('admin.settings.ollamaCloudUsage.enabled')}
                                  data-testid="ollama-cloud-usage-global-enabled"
                                  modelValue={ollamaCloudUsageForm.enabled}
                                  onChange={(v: any) => { updatePath(['ollamaCloudUsageForm', 'enabled'], v)}} />
                              </div>{ollamaCloudUsageForm.enabled ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted" htmlFor="ollama-cloud-usage-debounce">{t("admin.settings.ollamaCloudUsage.debounceMinutes")}</label>
                                    <input className="input w-32"
                                      id="ollama-cloud-usage-debounce"
                                      type="number"
                                      min="1"
                                      max="60"
                                      data-testid="ollama-cloud-usage-global-debounce"
                                      onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); saveOllamaCloudUsageSettings() }}
                                      value={ollamaCloudUsageForm.debounce_minutes ?? ''}
                                      onChange={($event: any) => { updatePath(['ollamaCloudUsageForm', 'debounce_minutes'], Number($event.target.value))}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.ollamaCloudUsage.debounceHint")}</p>
                                  </div>
                                  <div>
                                    <label className="mb-2 block text-sm font-medium surface-muted" htmlFor="ollama-cloud-usage-interval">{t("admin.settings.ollamaCloudUsage.intervalMinutes")}</label>
                                    <input className="input w-32"
                                      id="ollama-cloud-usage-interval"
                                      type="number"
                                      min="15"
                                      max="1440"
                                      data-testid="ollama-cloud-usage-global-interval"
                                      onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); saveOllamaCloudUsageSettings() }}
                                      value={ollamaCloudUsageForm.interval_minutes ?? ''}
                                      onChange={($event: any) => { updatePath(['ollamaCloudUsageForm', 'interval_minutes'], Number($event.target.value))}} />
                                    <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.ollamaCloudUsage.intervalHint")}</p>
                                  </div>
                                </div> : null}<div className="flex justify-end border-t border-[var(--surface-edge)] pt-4">
                                <button className="btn btn-primary btn-sm"
                                  type="button"
                                  disabled={ollamaCloudUsageSaving}
                                  data-testid="ollama-cloud-usage-global-save"
                                  onClick={saveOllamaCloudUsageSettings}>{ollamaCloudUsageSaving ? t("common.saving") : t("common.save")}</button>
                              </div></Fragment>}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.scheduling.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.scheduling.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t("admin.settings.scheduling.allowUngroupedKey")}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.scheduling.allowUngroupedKeyHint")}</p>
                            </div>
                            <Toggle modelValue={form.allow_ungrouped_key_scheduling} onChange={(v: any) => { updatePath(['form', 'allow_ungrouped_key_scheduling'], v)}} />
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4">
                            <div className="mb-3">
                              <label className="font-medium text-gray-900 dark:text-white">
                                {t(
                              "admin.settings.scheduling.accountSchedulingThresholdsTitle",
                            )}
                              </label>
                              <p className="mt-1 text-sm surface-muted">
                                {t(
                              "admin.settings.scheduling.accountSchedulingThresholdsDescription",
                            )}
                              </p>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.scheduling.accountSchedulingThresholdsGlobalHint",
                            )}
                              </p>
                              <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">
                                {t(
                              "admin.settings.scheduling.accountSchedulingThresholdsDisabledHint",
                            )}
                              </p>
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                              {((schedulingThresholdPlatforms) || []).map((platform) => (<div className="surface-subcard p-4" key={platform}>
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <label className="font-mono text-sm font-medium text-gray-900 dark:text-white">{platform}</label>
                                      <p className="mt-0.5 text-xs surface-muted">
                                        {t(
                                    "admin.settings.scheduling.accountSchedulingThresholdsRangeHint",
                                  )}
                                      </p>
                                    </div>
                                    <span className="rounded surface-inset px-2 py-0.5 text-[11px] font-medium surface-muted">{" % "}</span>
                                  </div>
                                  <input className="input mt-3"
                                    type="number"
                                    min="1"
                                    max="100"
                                    step="1"
                                    data-testid={`account-scheduling-threshold-${platform}`}
                                    placeholder="100"
                                    value={form.account_scheduling_thresholds[platform] ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'account_scheduling_thresholds', platform], Number($event.target.value))}} />
                                </div>))}
                            </div>
                          </div>
                          {!form.openai_advanced_scheduler_enabled ? <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-5">
                              <div>
                                <label className="text-sm font-medium surface-muted">{t("admin.settings.openaiExperimentalScheduler.lowRatePriorityTitle")}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.lowRatePriorityDescription")}</p>
                              </div>
                              <Toggle data-testid="openai-low-rate-priority-toggle"
                                modelValue={form.openai_low_upstream_rate_priority_enabled}
                                onChange={(v: any) => { updatePath(['form', 'openai_low_upstream_rate_priority_enabled'], v)}} />
                            </div> : null}
                          {!form.openai_advanced_scheduler_enabled && form.openai_low_upstream_rate_priority_enabled ? <div className="flex flex-col items-stretch gap-3 border-t border-[var(--surface-edge)] pt-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                              <div className="min-w-0">
                                <label className="text-sm font-medium surface-muted" htmlFor="openai-oauth-scheduling-rate-multiplier">{t("admin.settings.openaiExperimentalScheduler.oauthRateTitle")}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.oauthRatePriorityDescription")}</p>
                              </div>
                              <div className="relative w-full shrink-0 sm:w-32">
                                <input className="input pr-8"
                                  id="openai-oauth-scheduling-rate-multiplier"
                                  data-testid="openai-oauth-scheduling-rate-multiplier"
                                  min="0"
                                  required
                                  step="0.01"
                                  type="number"
                                  value={form.openai_oauth_scheduling_rate_multiplier ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'openai_oauth_scheduling_rate_multiplier'], Number($event.target.value))}} />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm surface-muted">x</span>
                              </div>
                            </div> : null}
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-5">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t("admin.settings.openaiExperimentalScheduler.title")}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.description")}</p>
                            </div>
                            <Toggle data-testid="openai-advanced-scheduler-toggle"
                              modelValue={form.openai_advanced_scheduler_enabled}
                              onChange={(v: any) => { updatePath(['form', 'openai_advanced_scheduler_enabled'], v)}} />
                          </div>
                          {form.openai_advanced_scheduler_enabled ? <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-5">
                              <div>
                                <label className="text-sm font-medium surface-muted">{t("admin.settings.openaiExperimentalScheduler.stickyWeightedTitle")}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.stickyWeightedDescription")}</p>
                              </div>
                              <Toggle modelValue={form.openai_advanced_scheduler_sticky_weighted_enabled}
                                onChange={(v: any) => { updatePath(['form', 'openai_advanced_scheduler_sticky_weighted_enabled'], v)}} />
                            </div> : null}
                          {form.openai_advanced_scheduler_enabled ? <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-5">
                              <div>
                                <label className="text-sm font-medium surface-muted">{t("admin.settings.openaiExperimentalScheduler.subscriptionPriorityTitle")}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.subscriptionPriorityDescription")}</p>
                              </div>
                              <Toggle modelValue={form.openai_advanced_scheduler_subscription_priority_enabled}
                                onChange={(v: any) => { updatePath(['form', 'openai_advanced_scheduler_subscription_priority_enabled'], v)}} />
                            </div> : null}
                          {form.openai_advanced_scheduler_enabled ? <div className="flex flex-col items-stretch gap-3 border-t border-[var(--surface-edge)] pt-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                              <div className="min-w-0">
                                <label className="text-sm font-medium surface-muted" htmlFor="openai-oauth-scheduling-rate-multiplier">{t("admin.settings.openaiExperimentalScheduler.oauthRateTitle")}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.oauthRateWeightedDescription")}</p>
                              </div>
                              <div className="relative w-full shrink-0 sm:w-32">
                                <input className="input pr-8"
                                  id="openai-oauth-scheduling-rate-multiplier"
                                  data-testid="openai-oauth-scheduling-rate-multiplier"
                                  min="0"
                                  required
                                  step="0.01"
                                  type="number"
                                  value={form.openai_oauth_scheduling_rate_multiplier ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'openai_oauth_scheduling_rate_multiplier'], Number($event.target.value))}} />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm surface-muted">x</span>
                              </div>
                            </div> : null}
                          {form.openai_advanced_scheduler_enabled ? <div className="border-t border-[var(--surface-edge)] pt-5">
                              <div>
                                <label className="text-sm font-medium surface-muted">{t("admin.settings.openaiExperimentalScheduler.weightsTitle")}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.openaiExperimentalScheduler.weightsDescription")}</p>
                              </div>
                              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
                                {((openAIAdvancedSchedulerWeightFields) || []).map((field) => (<label className="block" key={field.key}>
                                    <span className="text-xs font-medium surface-muted">{field.label}</span>
                                    <input className="input mt-1"
                                      inputMode="decimal"
                                      placeholder={field.placeholder}
                                      type="text"
                                      value={form[field.key] ?? ''}
                                      onChange={($event: any) => { updatePath(['form', field.key], $event.target.value)}} />
                                  </label>))}
                              </div>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.gatewayForwarding.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.gatewayForwarding.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="grid gap-5 border-b border-[var(--surface-edge)] pb-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                            <div>
                              <label className="text-sm font-medium surface-muted" htmlFor="grok-default-text-model">{t("admin.settings.gatewayForwarding.grokDefaultTextModel")}</label>
                              <input className="input mt-2 w-full"
                                id="grok-default-text-model"
                                type="text"
                                list="grok-default-text-model-options"
                                data-testid="grok-default-text-model"
                                placeholder="grok-4.5"
                                value={form.grok_default_text_model ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'grok_default_text_model'], $event.target.value.trim())}} />
                              <datalist id="grok-default-text-model-options">
                                <option value="grok-4.5"></option>
                                <option value="grok-4.1-fast"></option>
                                <option value="grok-4"></option>
                              </datalist>
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.gatewayForwarding.grokDefaultTextModelHint")}</p>
                            </div>
                            <div className="flex items-center justify-between gap-5 md:min-w-72">
                              <div>
                                <label className="text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.grokCrossClientMap")}</label>
                                <p className="mt-0.5 max-w-sm text-xs surface-muted">{t("admin.settings.gatewayForwarding.grokCrossClientMapHint")}</p>
                              </div>
                              <Toggle data-testid="grok-cross-client-model-map-toggle"
                                modelValue={form.grok_cross_client_model_map_enabled}
                                onChange={(v: any) => { updatePath(['form', 'grok_cross_client_model_map_enabled'], v)}} />
                            </div>
                          </div>
                          <div className="md:col-span-2">
                            <label className="text-sm font-medium surface-muted" htmlFor="grok-default-base-url-mode">{t("admin.settings.gatewayForwarding.grokDefaultBaseURLMode")}</label>
                            <Select className="mt-2 w-full"
                              id="grok-default-base-url-mode"
                              data-testid="grok-default-base-url-mode"
                              searchable={false}
                              options={[{ value: 'cli', label: t('admin.settings.gatewayForwarding.grokBaseURLModeCLI') }, { value: 'api', label: t('admin.settings.gatewayForwarding.grokBaseURLModeAPI') }, { value: 'us-east-1', label: t('admin.settings.gatewayForwarding.grokBaseURLModeUSEast1') }, { value: 'us-west-2', label: t('admin.settings.gatewayForwarding.grokBaseURLModeUSWest2') }, { value: 'eu-west-1', label: t('admin.settings.gatewayForwarding.grokBaseURLModeEUWest1') }]}
                              value={form.grok_default_base_url_mode}
                              onChange={(v: any) => { updatePath(['form', 'grok_default_base_url_mode'], v)}} />
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.gatewayForwarding.grokDefaultBaseURLModeHint")}</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.fingerprintUnification",
                            )}
                              </label>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.fingerprintUnificationHint",
                            )}
                              </p>
                            </div>
                            <Toggle modelValue={form.enable_fingerprint_unification} onChange={(v: any) => { updatePath(['form', 'enable_fingerprint_unification'], v)}} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.metadataPassthrough")}</label>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.metadataPassthroughHint",
                            )}
                              </p>
                            </div>
                            <Toggle modelValue={form.enable_metadata_passthrough} onChange={(v: any) => { updatePath(['form', 'enable_metadata_passthrough'], v)}} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.cchSigning")}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.gatewayForwarding.cchSigningHint")}</p>
                            </div>
                            <Toggle modelValue={form.enable_cch_signing} onChange={(v: any) => { updatePath(['form', 'enable_cch_signing'], v)}} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.claudeOAuthSystemPromptInjection",
                            )}
                              </label>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.claudeOAuthSystemPromptInjectionHint",
                            )}
                              </p>
                            </div>
                            <Toggle modelValue={form.enable_claude_oauth_system_prompt_injection}
                              onChange={(v: any) => { updatePath(['form', 'enable_claude_oauth_system_prompt_injection'], v)}} />
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">
                              {t(
                            "admin.settings.gatewayForwarding.claudeOAuthSystemPromptBlocks",
                          )}
                            </label>
                            <div className="space-y-3">
                              {((claudeOAuthSystemPromptBlocks) || []).map((block, index) => (<div className="surface-subcard p-4" key={block.id}>
                                  <div className={cls([
                              'flex flex-wrap items-center justify-between gap-3',
                              block.expanded && 'mb-3',
                            ])}>
                                    <div className="min-w-0">
                                      <div className="text-sm font-medium text-gray-900 dark:text-white">
                                        {t(
                                    "admin.settings.gatewayForwarding.systemBlockTitle",
                                    { index: index + 1 },
                                  )}
                                      </div>
                                      <div className="mt-0.5 text-xs surface-muted">{getClaudeOAuthPresetLabel(block.preset)}</div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button className="btn btn-secondary btn-sm px-2"
                                        type="button"
                                        title={block.expanded
                                    ? t(
                                        'admin.settings.gatewayForwarding.systemBlockHide',
                                      )
                                    : t(
                                        'admin.settings.gatewayForwarding.systemBlockShow',
                                      )}
                                        aria-label={block.expanded
                                    ? t(
                                        'admin.settings.gatewayForwarding.systemBlockHide',
                                      )
                                    : t(
                                        'admin.settings.gatewayForwarding.systemBlockShow',
                                      )}
                                        onClick={() => toggleClaudeOAuthSystemPromptBlock(index)}><Icon name={block.expanded ? 'eyeOff' : 'eye'} size="xs" /></button>
                                      <button className="btn btn-secondary btn-sm px-2"
                                        type="button"
                                        disabled={index === 0}
                                        onClick={() => moveClaudeOAuthSystemPromptBlock(index, -1)}><Icon name="arrowUp" size="xs" /></button>
                                      <button className="btn btn-secondary btn-sm px-2"
                                        type="button"
                                        disabled={index === claudeOAuthSystemPromptBlocks.length - 1}
                                        onClick={() => moveClaudeOAuthSystemPromptBlock(index, 1)}><Icon name="arrowDown" size="xs" /></button>
                                      <Toggle modelValue={block.enabled} onChange={(v: any) => { updatePath(['claudeOAuthSystemPromptBlocks', index, 'enabled'], v)}} />
                                      <button className="btn btn-secondary btn-sm px-2 text-red-600 hover:text-red-700 dark:text-red-400"
                                        type="button"
                                        onClick={() => removeClaudeOAuthSystemPromptBlock(index)}><Icon name="trash" size="xs" /></button>
                                    </div>
                                  </div>
                                  <div style={sty({ display: (block.expanded) ? undefined : 'none' })}>
                                    <div className="grid gap-3 md:grid-cols-2">
                                      <div>
                                        <label className="mb-1 block text-xs font-medium surface-muted">
                                          {t(
                                      "admin.settings.gatewayForwarding.systemBlockPreset",
                                    )}
                                        </label>
                                        <Select options={claudeOAuthSystemPromptPresetOptions}
                                          value={block.preset}
                                          onChange={(v: any) => { updatePath(['claudeOAuthSystemPromptBlocks', index, 'preset'], v)}} />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium surface-muted">
                                          {t(
                                      "admin.settings.gatewayForwarding.systemBlockType",
                                    )}
                                        </label>
                                        <Select options={claudeOAuthSystemPromptBlockTypeOptions} value={block.type} onChange={(v: any) => { updatePath(['claudeOAuthSystemPromptBlocks', index, 'type'], v)}} />
                                      </div>
                                    </div>
                                    <div className="mt-3">
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.gatewayForwarding.systemBlockText")}</label>
                                      <textarea className="input w-full resize-y font-mono text-xs leading-5"
                                        rows={6}
                                        onInput={() => markClaudeOAuthSystemPromptBlockCustom(block)}
                                        value={block.text ?? ''}
                                        onChange={($event: any) => { updatePath(['claudeOAuthSystemPromptBlocks', index, 'text'], $event.target.value)}}></textarea>
                                    </div>
                                    <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_160px]">
                                      <div className="flex items-center justify-between gap-4">
                                        <div>
                                          <label className="text-xs font-medium surface-muted">
                                            {t(
                                        "admin.settings.gatewayForwarding.systemBlockCacheControl",
                                      )}
                                          </label>
                                        </div>
                                        <Toggle modelValue={block.cacheControlEnabled} onChange={(v: any) => { updatePath(['claudeOAuthSystemPromptBlocks', index, 'cacheControlEnabled'], v)}} />
                                      </div>
                                      {block.cacheControlEnabled ? <div>
                                          <Select options={claudeOAuthSystemPromptCacheTTLOptions}
                                            value={block.cacheControlTTL}
                                            onChange={(v: any) => { updatePath(['claudeOAuthSystemPromptBlocks', index, 'cacheControlTTL'], v)}} />
                                        </div> : null}
                                    </div>
                                  </div>
                                </div>))}
                            </div>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button className="btn btn-secondary btn-sm" type="button" onClick={addClaudeOAuthSystemPromptBlock}><Icon name="plus" size="xs" />{" "}{t("admin.settings.gatewayForwarding.addSystemBlock")}</button>
                              <button className="btn btn-secondary btn-sm" type="button" onClick={resetClaudeOAuthSystemPromptBlocks}>
                                <Icon name="refresh" size="xs" />
                                {" "}
                                {t("admin.settings.gatewayForwarding.resetSystemBlocks")}
                              </button>
                            </div>
                            <p className="mt-1.5 text-xs surface-muted">
                              {t(
                            "admin.settings.gatewayForwarding.claudeOAuthSystemPromptBlocksHint",
                          )}
                            </p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.anthropicCacheTTL1hInjection",
                            )}
                              </label>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.anthropicCacheTTL1hInjectionHint",
                            )}
                              </p>
                            </div>
                            <Toggle modelValue={form.enable_anthropic_cache_ttl_1h_injection}
                              onChange={(v: any) => { updatePath(['form', 'enable_anthropic_cache_ttl_1h_injection'], v)}} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.rewriteMessageCacheControl",
                            )}
                              </label>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.rewriteMessageCacheControlHint",
                            )}
                              </p>
                            </div>
                            <Toggle modelValue={form.rewrite_message_cache_control} onChange={(v: any) => { updatePath(['form', 'rewrite_message_cache_control'], v)}} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.clientDatelineNormalization",
                            )}
                              </label>
                              <p className="mt-0.5 text-xs surface-muted">
                                {t(
                              "admin.settings.gatewayForwarding.clientDatelineNormalizationHint",
                            )}
                              </p>
                            </div>
                            <Toggle modelValue={form.enable_client_dateline_normalization}
                              onChange={(v: any) => { updatePath(['form', 'enable_client_dateline_normalization'], v)}} />
                          </div>
                          <div className="flex items-center justify-between gap-4 border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.gatewayForwarding.codexLegacyClientProfileCompatibility')}</label>
                              <p className="mt-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexLegacyClientProfileCompatibilityHint')}</p>
                            </div>
                            <Toggle data-testid="codex-legacy-client-profile-compatibility-toggle"
                              modelValue={form.codex_legacy_client_profile_compatibility_enabled}
                              onChange={(v: any) => { updatePath(['form', 'codex_legacy_client_profile_compatibility_enabled'], v)}} />
                          </div>
                          <div className="flex items-center justify-between gap-4 border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.gatewayForwarding.openaiCodexLocalGroupQuota')}</label>
                              <p className="mt-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.openaiCodexLocalGroupQuotaHint')}</p>
                            </div>
                            <Toggle modelValue={form.openai_codex_local_group_quota_enabled}
                              onChange={(v: any) => { updatePath(['form', 'openai_codex_local_group_quota_enabled'], v)}} />
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.webSearchEmulation.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.webSearchEmulation.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t("admin.settings.webSearchEmulation.enabled")}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.webSearchEmulation.enabledHint")}</p>
                            </div>
                            <Toggle modelValue={webSearchConfig.enabled} onChange={(v: any) => { updatePath(['webSearchConfig', 'enabled'], v)}} />
                          </div>
                          {webSearchConfig.enabled ? <div className="space-y-4">
                              <div className="flex items-center justify-between">
                                <label className="text-sm font-medium surface-muted">{t("admin.settings.webSearchEmulation.providers")}</label>
                                <button className="btn btn-secondary btn-sm" type="button" onClick={addWebSearchProvider}>{t("admin.settings.webSearchEmulation.addProvider")}</button>
                              </div>
                              {webSearchConfig.providers.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] p-4 text-center text-sm surface-muted">{t("admin.settings.webSearchEmulation.noProviders")}</div> : null}
                              {((webSearchConfig.providers) || []).map((provider, pIdx) => (<div className="surface-subcard" key={pIdx}>
                                  <div className="flex cursor-pointer items-center justify-between px-4 py-3"
                                    onClick={() => toggleProviderExpand(pIdx)}>
                                    <div className="flex items-center gap-3">
                                      <svg className={cls("h-4 w-4 text-gray-400 transition-transform", { 'rotate-90': expandedProviders[pIdx] })}
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path>
                                      </svg>
                                      <span className="inline-flex" onClick={($event: any) => { $event.stopPropagation() }}>
                                        <Select className="w-36"
                                          options={[
                                            { value: 'brave', label: 'Brave Search' },
                                            { value: 'tavily', label: 'Tavily' },
                                            { value: 'searchapi', label: 'SearchApi' },
                                          ]}
                                          value={provider.type}
                                          onChange={(v: any) => { updatePath(['webSearchConfig', 'providers', pIdx, 'type'], v)}} />
                                      </span>
                                      <span className="text-xs surface-muted">
                                        {provider.quota_used ?? 0}
                                        {" / "}
                                        {provider.quota_limit != null &&
                                provider.quota_limit > 0
                                  ? provider.quota_limit
                                  : "∞"}
                                      </span>
                                      {!expandedProviders[pIdx] &&
                                provider.api_key_configured ? <span className="text-xs text-green-500">
                                          {t(
                                  "admin.settings.webSearchEmulation.apiKeyConfigured",
                                )}
                                        </span> : null}
                                    </div>
                                    <button className="text-red-500 hover:text-red-700 text-xs surface-control"
                                      type="button"
                                      onClick={($event: any) => { $event.stopPropagation(); removeWebSearchProvider(pIdx) }}>{t("admin.settings.webSearchEmulation.removeProvider")}</button>
                                  </div>
                                  {expandedProviders[pIdx] ? <div className="space-y-3 border-t border-[var(--surface-edge)] px-4 pb-4 pt-3">
                                      <div>
                                        <label className="text-xs surface-muted">{t("admin.settings.webSearchEmulation.apiKey")}</label>
                                        <div className="relative">
                                          <input className={cls("input w-full text-sm", provider.api_key || provider.api_key_configured
                                    ? 'pr-16'
                                    : '')}
                                            type={apiKeyVisible[pIdx] ? 'text' : 'password'}
                                            placeholder={provider.api_key_configured
                                    ? '••••••••'
                                    : t(
                                        'admin.settings.webSearchEmulation.apiKeyPlaceholder',
                                      )}
                                            value={provider.api_key ?? ''}
                                            onChange={($event: any) => { updatePath(['webSearchConfig', 'providers', pIdx, 'api_key'], $event.target.value)}} />
                                          {provider.api_key || provider.api_key_configured ? <div className="absolute inset-y-0 right-0 flex items-center pr-1.5">
                                              <button className="rounded p-1 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                                                type="button"
                                                title={apiKeyVisible[pIdx]
                                      ? t(
                                          'admin.settings.webSearchEmulation.hideApiKey',
                                        )
                                      : t(
                                          'admin.settings.webSearchEmulation.showApiKey',
                                        )}
                                                onClick={() => updatePath(['apiKeyVisible', pIdx], !apiKeyVisible[pIdx])}>
                                                {!apiKeyVisible[pIdx] ? <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                                                    <path strokeLinecap="round"
                                                      strokeLinejoin="round"
                                                      strokeWidth="2"
                                                      d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path>
                                                  </svg> : <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round"
                                                      strokeLinejoin="round"
                                                      strokeWidth="2"
                                                      d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21"></path>
                                                  </svg>}
                                              </button>
                                              <button className={cls("rounded p-1 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted", {
                                    'opacity-30 cursor-not-allowed':
                                      !provider.api_key,
                                  })}
                                                type="button"
                                                title={t('admin.settings.webSearchEmulation.copyApiKey')}
                                                disabled={!provider.api_key}
                                                onClick={() => copyApiKey(pIdx)}>
                                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                  <path strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth="2"
                                                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path>
                                                </svg>
                                              </button>
                                            </div> : null}
                                        </div>
                                      </div>
                                      <div className="grid grid-cols-2 gap-3">
                                        <div>
                                          <label className="text-xs surface-muted">{t("admin.settings.webSearchEmulation.quotaLimit")}</label>
                                          <input className="input text-sm"
                                            type="number"
                                            min="1"
                                            placeholder={'∞'}
                                            value={provider.quota_limit ?? ''}
                                            onChange={($event: any) => { updatePath(['webSearchConfig', 'providers', pIdx, 'quota_limit'], Number($event.target.value))}} />
                                          <p className="mt-0.5 text-xs surface-muted">
                                            {t(
                                    "admin.settings.webSearchEmulation.quotaLimitHint",
                                  )}
                                          </p>
                                        </div>
                                        <div>
                                          <label className="text-xs surface-muted">{t("admin.settings.webSearchEmulation.subscribedAt")}</label>
                                          <DateTimePicker className="input text-sm"
                                            aria-label={t('admin.settings.webSearchEmulation.subscribedAt')}
                                            value={formatSubscribedAt(provider.subscribed_at)}
                                            type="date"
                                            onChange={value => updatePath(['webSearchConfig', 'providers', pIdx, 'subscribed_at'], parseSubscribedAt(value))} />
                                          <p className="mt-0.5 text-xs surface-muted">
                                            {t(
                                    "admin.settings.webSearchEmulation.subscribedAtHint",
                                  )}
                                          </p>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs surface-muted">{t("admin.settings.webSearchEmulation.quotaUsage")}:</span>
                                        {provider.quota_limit != null &&
                                provider.quota_limit > 0 ? <div className="flex-1 rounded-full surface-inset" style={{ height: "6px" }}>
                                            <div className={cls("h-full rounded-full transition-all", quotaPercentage(provider) > 90
                                    ? 'bg-red-500'
                                    : quotaPercentage(provider) > 70
                                      ? 'bg-yellow-500'
                                      : 'bg-green-500')}
                                              style={sty({
                                  width:
                                    Math.min(quotaPercentage(provider), 100) + '%',
                                })}></div>
                                          </div> : <div className="flex-1"></div>}
                                        <span className="text-xs surface-muted">
                                          {provider.quota_used ?? 0}
                                          {" / "}
                                          {provider.quota_limit != null &&
                                provider.quota_limit > 0
                                  ? provider.quota_limit
                                  : "∞"}
                                        </span>
                                        {(provider.quota_used ?? 0) > 0 ? <button className="text-xs text-primary-600 hover:text-primary-700 surface-control"
                                            type="button"
                                            onClick={() => resetWebSearchUsage(pIdx)}>{t("admin.settings.webSearchEmulation.resetUsage")}</button> : null}
                                      </div>
                                      <div className="flex items-end gap-3">
                                        <div className="flex-1">
                                          <label className="text-xs surface-muted">{t("admin.settings.webSearchEmulation.proxy")}</label>
                                          <ProxySelector proxies={webSearchProxies}
                                            modelValue={provider.proxy_id}
                                            onUpdateModelValue={(v: any) => { updatePath(['webSearchConfig', 'providers', pIdx, 'proxy_id'], v)}} />
                                        </div>
                                        <button className="btn btn-secondary btn-sm whitespace-nowrap" type="button" onClick={() => openTestDialog()}>{t("admin.settings.webSearchEmulation.test")}</button>
                                      </div>
                                    </div> : null}
                                </div>))}
                            </div> : null}
                        </div>
                      </div>
                      {wsTestDialogOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center surface-overlay"
                          onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; update({ wsTestDialogOpen: false })}}>
                          <div className="mx-4 w-full max-w-lg surface-panel p-6 shadow-xl">
                            <h3 className="mb-4 text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.webSearchEmulation.testResultTitle")}</h3>
                            <div className="flex items-center gap-2">
                              <input className="input flex-1 text-sm"
                                type="text"
                                placeholder={t('admin.settings.webSearchEmulation.testDefaultQuery')}
                                onKeyUp={($event: any) => { if ($event.key !== "Enter") return; testWebSearchProvider() }}
                                value={wsTestQuery ?? ''}
                                onChange={($event: any) => { update({ wsTestQuery: $event.target.value })}} />
                              <button className="btn btn-primary btn-sm"
                                type="button"
                                disabled={wsTestLoading}
                                onClick={() => testWebSearchProvider()}>
                                {wsTestLoading
                            ? t("admin.settings.webSearchEmulation.testing")
                            : t("admin.settings.webSearchEmulation.test")}
                              </button>
                            </div>
                            {wsTestResult ? <div className="mt-4 max-h-80 overflow-y-auto rounded-lg surface-inset p-4">
                                <p className="mb-2 text-sm font-medium surface-muted">
                                  {t("admin.settings.webSearchEmulation.testResultProvider")}
                                  {": "}
                                  {wsTestResult.provider}
                                </p>
                                {wsTestResult.results.length === 0 ? <div className="text-sm surface-muted">{t("admin.settings.webSearchEmulation.testNoResults")}</div> : null}
                                {((wsTestResult.results) || []).map((r, rIdx) => (<div className="mt-2 border-t border-[var(--surface-edge)] pt-2 first:mt-0 first:border-0 first:pt-0" key={rIdx}>
                                    <a className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400" href={r.url} target="_blank" rel="noreferrer">{r.title}</a>
                                    <p className="mt-0.5 text-xs surface-muted">{r.snippet}</p>
                                  </div>))}
                              </div> : null}
                            <div className="mt-4 flex justify-end">
                              <button className="btn btn-secondary btn-sm" type="button" onClick={() => update({ wsTestDialogOpen: false })}>{t("common.close")}</button>
                            </div>
                          </div>
                        </div> : null}
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.usageRecords.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.usageRecords.description')}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.user_error_view.label')}</label>
                              <p className="text-xs surface-muted">{t('admin.settings.user_error_view.description')}</p>
                            </div>
                            <Toggle aria-label={t('admin.settings.user_error_view.label')}
                              modelValue={form.allow_user_view_error_requests}
                              onChange={(v: any) => { updatePath(['form', 'allow_user_view_error_requests'], v)}} />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'general') ? undefined : 'none' })}>
                      <AppearanceSettingsCard active={activeTab === 'general'} />
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.site.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.site.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-6">
                          <div className="flex items-center justify-between surface-subcard border-amber-300 p-4">
                            <div>
                              <h3 className="text-sm font-medium text-gray-900 dark:text-white">{t("admin.settings.site.backendMode")}</h3>
                              <p className="mt-1 text-xs surface-muted">{t("admin.settings.site.backendModeDescription")}</p>
                            </div>
                            <Toggle modelValue={form.backend_mode_enabled} onChange={(v: any) => { updatePath(['form', 'backend_mode_enabled'], v)}} />
                          </div>
                          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted" htmlFor="settings-site-name">{t("admin.settings.site.siteName")}</label>
                              <input id="settings-site-name" className="input"
                                type="text"
                                placeholder={t('admin.settings.site.siteNamePlaceholder')}
                                value={form.site_name ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'site_name'], $event.target.value)}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.siteNameHint")}</p>
                            </div>
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted" htmlFor="settings-site-subtitle">{t("admin.settings.site.siteSubtitle")}</label>
                              <input id="settings-site-subtitle" className="input"
                                type="text"
                                placeholder={t('admin.settings.site.siteSubtitlePlaceholder')}
                                value={form.site_subtitle ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'site_subtitle'], $event.target.value)}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.siteSubtitleHint")}</p>
                            </div>
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.site.apiBaseUrl")}</label>
                            <input className="input font-mono text-sm"
                              type="text"
                              placeholder={t('admin.settings.site.apiBaseUrlPlaceholder')}
                              value={form.api_base_url ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'api_base_url'], $event.target.value)}} />
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.apiBaseUrlHint")}</p>
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4">
                            <h3 className="text-sm font-medium text-gray-900 dark:text-white">{t("admin.settings.site.tablePreferencesTitle")}</h3>
                            <p className="mt-1 text-xs surface-muted">{t("admin.settings.site.tablePreferencesDescription")}</p>
                            <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted" htmlFor="settings-table-page-size">{t("admin.settings.site.tableDefaultPageSize")}</label>
                                <input id="settings-table-page-size" className="input w-40"
                                  type="number"
                                  min="5"
                                  max="1000"
                                  step="1"
                                  value={form.table_default_page_size ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'table_default_page_size'], Number($event.target.value))}} />
                                <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.tableDefaultPageSizeHint")}</p>
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted" htmlFor="settings-table-page-size-options">{t("admin.settings.site.tablePageSizeOptions")}</label>
                                <input id="settings-table-page-size-options" className="input font-mono text-sm"
                                  type="text"
                                  placeholder={t('admin.settings.site.tablePageSizeOptionsPlaceholder')}
                                  value={tablePageSizeOptionsInput ?? ''}
                                  onChange={($event: any) => { update({ tablePageSizeOptionsInput: $event.target.value })}} />
                                <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.tablePageSizeOptionsHint")}</p>
                              </div>
                            </div>
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.site.customEndpoints.title")}</label>
                            <p className="mb-3 text-xs surface-muted">{t("admin.settings.site.customEndpoints.description")}</p>
                            <div className="space-y-3">
                              {((form.custom_endpoints) || []).map((ep, index) => (<div className="surface-subcard p-4" key={index}>
                                  <div className="mb-3 flex items-center justify-between">
                                    <span className="text-sm font-medium surface-muted">
                                      {t("admin.settings.site.customEndpoints.itemLabel", {
                                  n: index + 1,
                                })}
                                    </span>
                                    <button className="rounded p-1 text-red-400 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                      type="button"
                                      onClick={() => removeEndpoint(index)}>
                                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                        <path strokeLinecap="round"
                                          strokeLinejoin="round"
                                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                                      </svg>
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.site.customEndpoints.name")}</label>
                                      <input className="input text-sm"
                                        type="text"
                                        placeholder={t(
                                    'admin.settings.site.customEndpoints.namePlaceholder',
                                  )}
                                        value={ep.name ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'custom_endpoints', index, 'name'], $event.target.value)}} />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.site.customEndpoints.endpointUrl")}</label>
                                      <input className="input font-mono text-sm"
                                        type="url"
                                        placeholder={t(
                                    'admin.settings.site.customEndpoints.endpointUrlPlaceholder',
                                  )}
                                        value={ep.endpoint ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'custom_endpoints', index, 'endpoint'], $event.target.value)}} />
                                    </div>
                                    <div className="sm:col-span-2">
                                      <label className="mb-1 block text-xs font-medium surface-muted">
                                        {t(
                                    "admin.settings.site.customEndpoints.descriptionLabel",
                                  )}
                                      </label>
                                      <input className="input text-sm"
                                        type="text"
                                        placeholder={t(
                                    'admin.settings.site.customEndpoints.descriptionPlaceholder',
                                  )}
                                        value={ep.description ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'custom_endpoints', index, 'description'], $event.target.value)}} />
                                    </div>
                                  </div>
                                </div>))}
                            </div>
                            <button className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2.5 text-sm transition-colors hover:border-primary-400 hover:text-primary-600 dark:hover:border-primary-500 dark:hover:text-primary-400 surface-control surface-muted"
                              type="button"
                              onClick={addEndpoint}>
                              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"></path></svg>
                              {" "}
                              {t("admin.settings.site.customEndpoints.add")}
                            </button>
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.site.contactInfo")}</label>
                            <input className="input"
                              type="text"
                              placeholder={t('admin.settings.site.contactInfoPlaceholder')}
                              value={form.contact_info ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'contact_info'], $event.target.value)}} />
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.contactInfoHint")}</p>
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.site.docUrl")}</label>
                            <input className="input font-mono text-sm"
                              type="url"
                              placeholder={t('admin.settings.site.docUrlPlaceholder')}
                              value={form.doc_url ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'doc_url'], $event.target.value)}} />
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.docUrlHint")}</p>
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.site.siteLogo")}</label>
                            <ImageUpload mode="image"
                              uploadLabel={t('admin.settings.site.uploadImage')}
                              removeLabel={t('admin.settings.site.remove')}
                              hint={t('admin.settings.site.logoHint')}
                              maxSize={300 * 1024}
                              value={form.site_logo}
                              onChange={(v: any) => { updatePath(['form', 'site_logo'], v)}} />
                          </div>
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.site.homeContent")}</label>
                            <textarea className="input font-mono text-sm"
                              rows={6}
                              placeholder={t('admin.settings.site.homeContentPlaceholder')}
                              value={form.home_content ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'home_content'], $event.target.value)}}></textarea>
                            <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.site.homeContentHint")}</p>
                            <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">{t("admin.settings.site.homeContentIframeWarning")}</p>
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.site.compactHome")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.site.compactHomeHint")}</p>
                            </div>
                            <Toggle data-testid="compact-home-toggle"
                              modelValue={form.compact_home_enabled}
                              onChange={(v: any) => { updatePath(['form', 'compact_home_enabled'], v)}} />
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.site.hideCcsImportButton")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.site.hideCcsImportButtonHint")}</p>
                            </div>
                            <Toggle modelValue={form.hide_ccs_import_button} onChange={(v: any) => { updatePath(['form', 'hide_ccs_import_button'], v)}} />
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.customMenu.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.customMenu.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          {((form.custom_menu_items) || []).map((item, index) => (<div className="surface-subcard p-4" key={item.id || index}>
                              <div className="mb-3 flex items-center justify-between">
                                <span className="text-sm font-medium surface-muted">{t("admin.settings.customMenu.itemLabel", { n: index + 1 })}</span>
                                <div className="flex items-center gap-2">
                                  {index > 0 ? <button className="rounded p-1 hover:surface-hover hover:text-gray-600 surface-control surface-muted"
                                      type="button"
                                      title={t('admin.settings.customMenu.moveUp')}
                                      onClick={() => moveMenuItem(index, -1)}>
                                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7"></path></svg>
                                    </button> : null}
                                  {index < form.custom_menu_items.length - 1 ? <button className="rounded p-1 hover:surface-hover hover:text-gray-600 surface-control surface-muted"
                                      type="button"
                                      title={t('admin.settings.customMenu.moveDown')}
                                      onClick={() => moveMenuItem(index, 1)}>
                                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7"></path></svg>
                                    </button> : null}
                                  <button className="rounded p-1 text-red-400 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                    type="button"
                                    title={t('admin.settings.customMenu.remove')}
                                    onClick={() => removeMenuItem(index)}>
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                      <path strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                                    </svg>
                                  </button>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.customMenu.name")}</label>
                                  <input className="input text-sm"
                                    type="text"
                                    placeholder={t('admin.settings.customMenu.namePlaceholder')}
                                    value={item.label ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'custom_menu_items', index, 'label'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.customMenu.visibility")}</label>
                                  <Select triggerClass="text-sm"
                                    searchable={false}
                                    options={[{ value: 'user', label: t('admin.settings.customMenu.visibilityUser') }, { value: 'admin', label: t('admin.settings.customMenu.visibilityAdmin') }]}
                                    value={item.visibility}
                                    onChange={(v: any) => { updatePath(['form', 'custom_menu_items', index, 'visibility'], v)}} />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.customMenu.url")}</label>
                                  <input className="input font-mono text-sm"
                                    type="url"
                                    placeholder={t('admin.settings.customMenu.urlPlaceholder')}
                                    value={item.url ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'custom_menu_items', index, 'url'], $event.target.value)}} />
                                </div>
                                <label className="flex items-center gap-2 sm:col-span-2">
                                  <input type="checkbox"
                                    data-testid="custom-menu-hide-open-button"
                                    checked={Boolean(item.hide_open_button)}
                                    onChange={($event: any) => { updatePath(['form', 'custom_menu_items', index, 'hide_open_button'], $event.target.checked as any)}} />
                                  <span className="text-sm surface-muted">{t("admin.settings.customMenu.hideOpenButton")}</span>
                                </label>
                                <div className="sm:col-span-2">
                                  <label className="mb-1 block text-xs font-medium surface-muted">{t("admin.settings.customMenu.iconSvg")}</label>
                                  <ImageUpload value={item.icon_svg}
                                    mode="svg"
                                    size="sm"
                                    uploadLabel={t('admin.settings.customMenu.uploadSvg')}
                                    removeLabel={t('admin.settings.customMenu.removeSvg')}
                                    onChange={(v: string) => (updatePath(['form', 'custom_menu_items', index, 'icon_svg'], v))} />
                                </div>
                              </div>
                            </div>))}
                          <button className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--surface-edge)] py-3 text-sm transition-colors hover:border-primary-400 hover:text-primary-600 dark:hover:border-primary-500 dark:hover:text-primary-400 surface-control surface-muted"
                            type="button"
                            onClick={addMenuItem}>
                            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"></path></svg>
                            {" "}
                            {t("admin.settings.customMenu.add")}
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'agreement') ? undefined : 'none' })}>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="flex w-full flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div>
                              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{localText("登录条款确认", "Login agreement")}</h2>
                              <p className="mt-1 text-sm surface-muted">
                                {localText(
                                "控制登录页是否要求用户先阅读并同意服务条款、隐私政策或其他 Markdown 文档。",
                                "Control whether the login page requires users to accept Markdown policy documents first.",
                              )}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-sm surface-muted">
                                {form.login_agreement_enabled ? localText("已启用", "Enabled") : localText("未启用", "Disabled")}
                              </span>
                              <Toggle modelValue={form.login_agreement_enabled} onChange={(v: any) => { updatePath(['form', 'login_agreement_enabled'], v)}} />
                            </div>
                          </div>
                        </div>
                        <div className="section-body space-y-6">
                          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_220px]">
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{localText("展示形式", "Display mode")}</label>
                              <div className="grid grid-cols-2 gap-2 rounded-lg surface-inset p-1">
                                <button className={cls("inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition surface-control", form.login_agreement_mode === 'modal'
                                ? 'surface-field text-primary-700 shadow-sm dark:text-primary-300'
                                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white')}
                                  type="button"
                                  onClick={() => updatePath(['form', 'login_agreement_mode'], 'modal')}><Icon name="shield" size="sm" />{" "}{t('admin.settings.agreementEditor.modal')}</button>
                                <button className={cls("inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition surface-control", form.login_agreement_mode === 'checkbox'
                                ? 'surface-field text-primary-700 shadow-sm dark:text-primary-300'
                                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white')}
                                  type="button"
                                  onClick={() => updatePath(['form', 'login_agreement_mode'], 'checkbox')}><Icon name="checkCircle" size="sm" />{" "}{t('admin.settings.agreementEditor.checkbox')}</button>
                              </div>
                              <p className="mt-1.5 text-xs surface-muted">
                                {form.login_agreement_mode === "checkbox"
                              ? localText("复选框会显示在登录按钮下方，未勾选前所有登录入口禁用。", "The checkbox appears below the login button and gates all login actions.")
                              : localText("弹窗会在登录页打开，用户拒绝后所有登录入口保持禁用。", "The modal opens on the login page and gates all login actions until accepted.")}
                              </p>
                            </div>
                            <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{localText("条款更新日期", "Updated date")}</label>
                              <DateTimePicker className="input"
                                aria-label={localText('条款更新日期', 'Updated date')}
                                type="date"
                                value={form.login_agreement_updated_at}
                                onChange={(v: any) => { updatePath(['form', 'login_agreement_updated_at'], v)}} />
                              <p className="mt-1.5 text-xs surface-muted">
                                {localText("日期或文档内容变化后，用户需要重新同意。", "Changing the date or content requires fresh consent.")}
                              </p>
                            </div>
                          </div>
                          <div>
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div>
                                <h3 className="text-sm font-medium text-gray-900 dark:text-white">{localText("协议文档", "Agreement documents")}</h3>
                                <p className="mt-1 text-xs surface-muted">
                                  {localText(
                                "文档名称可自定义，内容按 Markdown 保存。可参考：服务条款、使用政策、支持的国家和地区、服务特定条款。",
                                "Document titles are customizable and content is saved as Markdown.",
                              )}
                                </p>
                              </div>
                              <button className="btn btn-primary btn-sm inline-flex items-center gap-1.5" type="button" onClick={addLoginAgreementDocument}><Icon name="plus" size="sm" />{" "}{t('admin.settings.agreementEditor.add')}</button>
                            </div>
                            <div className="mt-4 space-y-3">
                              {((form.login_agreement_documents) || []).map((doc, index) => (<div className="surface-subcard p-4" key={doc.id || index}>
                                  <div className="mb-3 flex items-center justify-between gap-3">
                                    <div className="flex min-w-0 items-center gap-3">
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md surface-inset surface-muted">
                                        <Icon name={index === 1
                                      ? 'shield'
                                      : index === 2
                                        ? 'globe'
                                        : index === 3
                                          ? 'cog'
                                          : 'document'}
                                          size="sm" />
                                      </span>
                                      <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{doc.title || localText("未命名文档", "Untitled document")}</p>
                                        <p className="truncate text-xs surface-muted">{loginAgreementRoutePath(doc, index)}</p>
                                      </div>
                                    </div>
                                    <button className="rounded-md p-2 text-red-400 transition hover:bg-red-50/25 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-red-900/20 surface-control"
                                      type="button"
                                      aria-label={`${t('common.remove')} ${doc.title}`}
                                      disabled={form.login_agreement_enabled &&
                                form.login_agreement_documents.length <= 1}
                                      onClick={() => removeLoginAgreementDocument(index)}><Icon name="trash" size="sm" /></button>
                                  </div>
                                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{localText("文档名称", "Document title")}</label>
                                      <input className="input text-sm"
                                        type="text"
                                        placeholder={localText('例如：服务条款', 'Example: Terms of Service')}
                                        value={doc.title ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'login_agreement_documents', index, 'title'], $event.target.value)}} />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium surface-muted">{localText("路由标识", "Route slug")}</label>
                                      <div className="flex overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500">
                                        <span className="inline-flex shrink-0 items-center border-r border-[var(--surface-edge)] surface-inset px-3 text-sm surface-muted">{" /legal/ "}</span>
                                        <input className="min-w-0 flex-1 border-0 bg-transparent px-3 py-2 text-sm text-gray-900 outline-hidden placeholder:text-gray-400 focus:ring-0 dark:text-white dark:placeholder:text-dark-500"
                                          type="text"
                                          placeholder="usage-policy"
                                          value={doc.id ?? ''}
                                          onChange={($event: any) => { updatePath(['form', 'login_agreement_documents', index, 'id'], $event.target.value)}} />
                                      </div>
                                    </div>
                                  </div>
                                  <div className="mt-3">
                                    <label className="mb-1 block text-xs font-medium surface-muted">{localText("Markdown 内容", "Markdown content")}</label>
                                    <textarea className="input font-mono text-sm"
                                      rows={8}
                                      placeholder={localText('在这里填写正式 Markdown 内容。', 'Write the final Markdown content here.')}
                                      value={doc.content_md ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'login_agreement_documents', index, 'content_md'], $event.target.value)}}></textarea>
                                  </div>
                                </div>))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'features') ? undefined : 'none' })}>
                      <div className="card workspace-shell">
                        <div className="section-body flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.promoCode.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.promoCode.description')}</p>
                          </div>
                          <Toggle aria-label={t('admin.settings.features.promoCode.title')}
                            modelValue={form.promo_code_enabled}
                            onChange={(v: any) => { updatePath(['form', 'promo_code_enabled'], v)}} />
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.qualityInspection.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.qualityInspection.description')}</p>
                            <p className="mt-1.5 text-xs">
                              <RouterLink className="inline-flex items-center gap-1 text-primary-600 hover:underline dark:text-primary-400"
                                to="/admin/quality-inspection">
                                {t('admin.settings.features.qualityInspection.configureLink')}
                                {" "}
                                <span aria-hidden="true">→</span>
                              </RouterLink>
                            </p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between gap-4">
                            <div className="min-w-0">
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.qualityInspection.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.qualityInspection.enabledHint')}</p>
                            </div>
                            <Toggle modelValue={form.model_quality_inspection_enabled} onChange={(v: any) => { updatePath(['form', 'model_quality_inspection_enabled'], v)}} />
                          </div>
                          {form.model_quality_inspection_enabled ? <div className="space-y-5">
                              <div className="flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                  <label className="text-sm font-medium surface-muted">{t('admin.settings.features.qualityInspection.quarantine')}</label>
                                  <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.qualityInspection.quarantineHint')}</p>
                                </div>
                                <Toggle modelValue={form.quality_inspection_quarantine_enabled}
                                  onChange={(v: any) => { updatePath(['form', 'quality_inspection_quarantine_enabled'], v)}} />
                              </div>
                              {form.quality_inspection_quarantine_enabled ? <div className="grid gap-4 md:grid-cols-2">
                                  <label className="block">
                                    <span className="input-label">{t('admin.settings.features.qualityInspection.cooldown')}</span>
                                    <input className="input"
                                      type="number"
                                      min="5"
                                      max="10080"
                                      value={form.quality_inspection_quarantine_cooldown_minutes ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'quality_inspection_quarantine_cooldown_minutes'], Number($event.target.value))}} />
                                  </label>
                                </div> : null}
                              <div className="grid gap-4 md:grid-cols-2">
                                <label className="block">
                                  <span className="input-label">{t('admin.settings.features.qualityInspection.maxRequests')}</span>
                                  <input className="input"
                                    type="number"
                                    min="1"
                                    max="200"
                                    value={form.quality_inspection_max_requests_per_round ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'quality_inspection_max_requests_per_round'], Number($event.target.value))}} />
                                  <span className="mt-1 block text-xs surface-muted">{t('admin.settings.features.qualityInspection.maxRequestsHint')}</span>
                                </label>
                                <label className="block">
                                  <span className="input-label">{t('admin.settings.features.qualityInspection.stabilityRounds')}</span>
                                  <input className="input"
                                    type="number"
                                    min="3"
                                    max="30"
                                    value={form.quality_inspection_stability_rounds ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'quality_inspection_stability_rounds'], Number($event.target.value))}} />
                                  <span className="mt-1 block text-xs surface-muted">{t('admin.settings.features.qualityInspection.stabilityHint')}</span>
                                </label>
                              </div>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.channelMonitor.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.channelMonitor.description')}</p>
                            <p className="mt-1.5 text-xs">
                              <RouterLink className="inline-flex items-center gap-1 text-primary-600 hover:underline dark:text-primary-400"
                                to="/admin/channels/monitor">
                                {t('admin.settings.features.channelMonitor.configureLink')}
                                {" "}
                                <span aria-hidden="true">→</span>
                              </RouterLink>
                            </p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.channelMonitor.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.channelMonitor.enabledHint')}</p>
                            </div>
                            <Toggle modelValue={form.channel_monitor_enabled} onChange={(v: any) => { updatePath(['form', 'channel_monitor_enabled'], v)}} />
                          </div>
                          {form.channel_monitor_enabled ? <div className="space-y-5">
                              {form.channel_monitor_mode === 'v3' ? <div className="flex items-center justify-between gap-4">
                                  <div>
                                    <label className="input-label">{t('featureExtensions.probesEnabled')}</label>
                                    <p className="text-xs surface-muted">{t('featureExtensions.probesHint')}</p>
                                  </div>
                                  <Toggle modelValue={form.channel_monitor_v1_enabled} onChange={(v: any) => { updatePath(['form', 'channel_monitor_v1_enabled'], v)}} />
                                </div> : null}
                              <div>
                                <label className="input-label">{t('admin.settings.features.channelMonitor.mode')}</label>
                                <div className="segmented-control mt-1.5 w-full max-w-lg"
                                  role="group"
                                  aria-label={t('admin.settings.features.channelMonitor.mode')}
                                  data-testid="channel-monitor-mode">
                                  {((channelMonitorModes) || []).map((mode) => (<button className="segmented-option"
                                      type="button"
                                      data-mode={mode}
                                      aria-pressed={form.channel_monitor_mode === mode}
                                      onClick={() => updatePath(['form', 'channel_monitor_mode'], mode)}
                                      key={mode}>{t(`admin.settings.features.channelMonitor.mode${mode.toUpperCase()}`)}</button>))}
                                </div>
                                <p className="mt-1.5 text-xs surface-muted">
                                  {form.channel_monitor_mode === 'v3'
                          ? t('admin.settings.features.channelMonitor.modeV3Hint')
                          : form.channel_monitor_mode === 'v2'
                            ? t('admin.settings.features.channelMonitor.modeV2Hint')
                            : t('admin.settings.features.channelMonitor.modeV1Hint')}
                                </p>
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.channelMonitor.modeHint')}</p>
                              </div>
                              {form.channel_monitor_mode === 'v1' ? <div>
                                  <label className="input-label">
                                    {t('admin.settings.features.channelMonitor.defaultInterval')}
                                    {" "}
                                    <span className="text-red-500">*</span>
                                  </label>
                                  <input className="input"
                                    type="number"
                                    min="15"
                                    max="3600"
                                    value={form.channel_monitor_default_interval_seconds ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'channel_monitor_default_interval_seconds'], Number($event.target.value))}} />
                                  <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.channelMonitor.defaultIntervalHint')}</p>
                                </div> : null}
                              {showChannelMonitorProbeTimeouts ? <div className="space-y-2">
                                  <div className="grid gap-4 sm:grid-cols-2">
                                    <div>
                                      <label className="input-label" htmlFor="channel-monitor-probe-header-timeout">{t('admin.settings.features.channelMonitor.probeResponseHeaderTimeout')}</label>
                                      <input className="input"
                                        id="channel-monitor-probe-header-timeout"
                                        type="number"
                                        min="1"
                                        max={channelMonitorProbeTimeoutMaxSeconds}
                                        value={form.channel_monitor_probe_response_header_timeout_seconds ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'channel_monitor_probe_response_header_timeout_seconds'], Number($event.target.value))}} />
                                    </div>
                                    <div>
                                      <label className="input-label" htmlFor="channel-monitor-probe-total-timeout">{t('admin.settings.features.channelMonitor.probeTotalTimeout')}</label>
                                      <input className="input"
                                        id="channel-monitor-probe-total-timeout"
                                        type="number"
                                        min="1"
                                        max={channelMonitorProbeTimeoutMaxSeconds}
                                        value={form.channel_monitor_probe_total_timeout_seconds ?? ''}
                                        onChange={($event: any) => { updatePath(['form', 'channel_monitor_probe_total_timeout_seconds'], Number($event.target.value))}} />
                                    </div>
                                  </div>
                                  <p className="text-xs surface-muted">{t('admin.settings.features.channelMonitor.probeTimeoutsHint')}</p>
                                </div> : null}
                              {form.channel_monitor_mode === 'v2' ? <div className="space-y-4">
                                  <div className="flex items-start justify-between gap-4">
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.settings.features.channelMonitor.hideThroughput')}</p>
                                      <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.channelMonitor.hideThroughputHint')}</p>
                                    </div>
                                    <Toggle modelValue={form.channel_monitor_hide_throughput} onChange={(v: any) => { updatePath(['form', 'channel_monitor_hide_throughput'], v)}} />
                                  </div>
                                  <div className="flex items-start justify-between gap-4">
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.settings.features.channelMonitor.hideUserRanking')}</p>
                                      <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.channelMonitor.hideUserRankingHint')}</p>
                                    </div>
                                    <Toggle modelValue={form.channel_monitor_hide_user_ranking}
                                      onChange={(v: any) => { updatePath(['form', 'channel_monitor_hide_user_ranking'], v)}} />
                                  </div>
                                </div> : null}
                              {form.channel_monitor_mode === 'v1' ? <div className="flex items-start justify-between gap-4">
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.settings.features.channelMonitor.showQuota')}</p>
                                    <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.channelMonitor.showQuotaHint')}</p>
                                  </div>
                                  <Toggle modelValue={form.channel_monitor_show_quota} onChange={(v: any) => { updatePath(['form', 'channel_monitor_show_quota'], v)}} />
                                </div> : null}
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.availableChannels.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.availableChannels.description')}</p>
                            <p className="mt-1.5 text-xs">
                              <RouterLink className="inline-flex items-center gap-1 text-primary-600 hover:underline dark:text-primary-400"
                                to="/admin/channels/pricing">
                                {t('admin.settings.features.availableChannels.configureLink')}
                                {" "}
                                <span aria-hidden="true">→</span>
                              </RouterLink>
                            </p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.availableChannels.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.availableChannels.enabledHint')}</p>
                            </div>
                            <Toggle modelValue={form.available_channels_enabled} onChange={(v: any) => { updatePath(['form', 'available_channels_enabled'], v)}} />
                          </div>
                          <div>
                            <label className="input-label" htmlFor="available-channels-layout">{t('admin.settings.features.catalogLayout.title')}</label>
                            <Select id="available-channels-layout"
                              aria-label={t('admin.settings.features.catalogLayout.title')}
                              searchable={false}
                              options={catalogLayoutOptions}
                              value={form.available_channels_layout}
                              onChange={(v: any) => { updatePath(['form', 'available_channels_layout'], v)}} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.catalogLayout.hint')}</p>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.modelPlaza.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.modelPlaza.description')}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.modelPlaza.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.modelPlaza.enabledHint')}</p>
                            </div>
                            <Toggle aria-label={t('admin.settings.features.modelPlaza.enabled')} modelValue={form.model_plaza_enabled} onChange={(v: any) => { updatePath(['form', 'model_plaza_enabled'], v)}} />
                          </div>
                          <div>
                            <label className="input-label" htmlFor="model-plaza-layout">{t('admin.settings.features.catalogLayout.title')}</label>
                            <Select id="model-plaza-layout"
                              aria-label={t('admin.settings.features.catalogLayout.title')}
                              searchable={false}
                              options={catalogLayoutOptions}
                              value={form.model_plaza_layout}
                              onChange={(v: any) => { updatePath(['form', 'model_plaza_layout'], v)}} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.catalogLayout.hint')}</p>
                          </div>
                          {form.model_plaza_enabled ? <div className="flex items-center justify-between">
                              <div>
                                <label className="text-sm font-medium surface-muted">{t('admin.settings.features.modelPlaza.requireAuth')}</label>
                                <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.modelPlaza.requireAuthHint')}</p>
                              </div>
                              <Toggle modelValue={form.model_plaza_require_auth} onChange={(v: any) => { updatePath(['form', 'model_plaza_require_auth'], v)}} />
                            </div> : null}
                          {form.model_plaza_enabled && !form.model_plaza_require_auth ? <p className="rounded-lg border border-amber-500 bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                              role="alert">{t('admin.settings.features.modelPlaza.publicExposureWarning')}</p> : null}
                          {form.model_plaza_enabled ? <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.modelPlaza.priceDescription')}</label>
                              <p className="mb-2 mt-0.5 text-xs surface-muted">{t('admin.settings.features.modelPlaza.priceDescriptionHint')}</p>
                              <textarea className="input font-mono text-sm"
                                rows={6}
                                value={form.model_plaza_description ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'model_plaza_description'], $event.target.value)}}></textarea>
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.siteBillingMode.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.siteBillingMode.description')}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.siteBillingMode.label')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{siteBillingModeHint}</p>
                            </div>
                            <div className="w-full shrink-0 sm:w-56">
                              <Select value={siteBillingMode}
                                options={siteBillingModeOptions}
                                onChange={($event: any) => setSiteBillingMode($event as SiteBillingMode)} />
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.pluginManagement.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.pluginManagement.description')}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.pluginManagement.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.pluginManagement.enabledHint')}</p>
                            </div>
                            <Toggle modelValue={form.plugin_management_enabled} onChange={(v: any) => { updatePath(['form', 'plugin_management_enabled'], v)}} />
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.riskControl.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.riskControl.description')}</p>
                            <p className="mt-1.5 text-xs">
                              <RouterLink className="inline-flex items-center gap-1 text-primary-600 hover:underline dark:text-primary-400"
                                to="/admin/risk-control">
                                {t('admin.settings.features.riskControl.configureLink')}
                                {" "}
                                <span aria-hidden="true">→</span>
                              </RouterLink>
                            </p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.riskControl.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.riskControl.enabledHint')}</p>
                            </div>
                            <Toggle modelValue={form.risk_control_enabled} onChange={(v: any) => { updatePath(['form', 'risk_control_enabled'], v)}} />
                          </div>
                          <div>
                            <label className="input-label">{t('admin.settings.features.riskControl.riskControlUserAllowlist')}</label>
                            <OpenAIFastPolicyUserSelector modelValue={riskControlAllowlistedUserIds}
                              onUpdateModelValue={(v: any) => { setRiskControlAllowlistedUserIds(v)}} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.riskControl.riskControlUserAllowlistHint')}</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.riskControl.disconnectBan')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.riskControl.disconnectBanHint')}</p>
                            </div>
                            <Toggle data-testid="client-disconnect-ban-toggle"
                              modelValue={form.client_disconnect_consecutive_ban_enabled}
                              onChange={(v: any) => { updatePath(['form', 'client_disconnect_consecutive_ban_enabled'], v)}} />
                          </div>
                          <div>
                            <label className="input-label">
                              {t('admin.settings.features.riskControl.disconnectBanThreshold')}
                              {" "}
                              <span className="text-red-500">*</span>
                            </label>
                            <input className="input"
                              type="number"
                              min="1"
                              max="1000"
                              data-testid="client-disconnect-ban-threshold"
                              value={form.client_disconnect_consecutive_ban_threshold ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'client_disconnect_consecutive_ban_threshold'], Number($event.target.value))}} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.riskControl.disconnectBanThresholdHint')}</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.riskControl.cyberSessionBlock')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.riskControl.cyberSessionBlockHint')}</p>
                            </div>
                            <Toggle modelValue={form.cyber_session_block_enabled} onChange={(v: any) => { updatePath(['form', 'cyber_session_block_enabled'], v)}} />
                          </div>
                          {form.cyber_session_block_enabled ? <div>
                              <label className="input-label">
                                {t('admin.settings.features.riskControl.cyberSessionBlockTTL')}
                                {" "}
                                <span className="text-red-500">*</span>
                              </label>
                              <input className="input"
                                type="number"
                                min="1"
                                value={form.cyber_session_block_ttl_seconds ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'cyber_session_block_ttl_seconds'], Number($event.target.value))}} />
                            </div> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.affiliate.title')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('admin.settings.features.affiliate.description')}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-5">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-sm font-medium surface-muted">{t('admin.settings.features.affiliate.enabled')}</label>
                              <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.affiliate.enabledHint')}</p>
                            </div>
                            <Toggle modelValue={form.affiliate_enabled} onChange={handleAffiliateEnabledChange} />
                          </div>
                          {form.affiliate_enabled ? <div className="space-y-6">
                              <div className="flex items-center justify-between">
                                <div>
                                  <label className="text-sm font-medium surface-muted">{t('admin.settings.features.affiliate.orderRequired')}</label>
                                  <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.affiliate.orderRequiredHint')}</p>
                                </div>
                                <Toggle modelValue={form.affiliate_order_required} onChange={(v: any) => { updatePath(['form', 'affiliate_order_required'], v)}} />
                              </div>
                              {form.affiliate_order_required ? <div>
                                  <label className="input-label" htmlFor="affiliate-cny-per-usd">{t('admin.settings.features.affiliate.fxRate')}</label>
                                  <input className="input"
                                    id="affiliate-cny-per-usd"
                                    inputMode="decimal"
                                    required
                                    value={form.affiliate_cny_per_usd ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'affiliate_cny_per_usd'], $event.target.value)}} />
                                  <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.fxHint')}</p>
                                </div> : null}
                              <div className="flex items-center justify-between">
                                <div>
                                  <label className="text-sm font-medium surface-muted">{t('admin.settings.features.affiliate.adminRechargeRebate')}</label>
                                  <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.affiliate.adminRechargeRebateHint')}</p>
                                </div>
                                <Toggle disabled={form.affiliate_order_required}
                                  modelValue={form.affiliate_admin_recharge_enabled}
                                  onChange={(v: any) => { updatePath(['form', 'affiliate_admin_recharge_enabled'], v)}} />
                              </div>
                              <div>
                                <label className="input-label">{t('admin.settings.features.affiliate.rebateRate')}</label>
                                <div className="relative">
                                  <input className="input pr-8"
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    placeholder="20"
                                    value={form.affiliate_rebate_rate ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'affiliate_rebate_rate'], Number($event.target.value))}} />
                                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 surface-muted">%</span>
                                </div>
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.rebateRateHint')}</p>
                              </div>
                              <div>
                                <label className="input-label">{t('admin.settings.features.affiliate.freezeHours')}</label>
                                <input className="input"
                                  type="number"
                                  step="1"
                                  min="0"
                                  max="720"
                                  value={form.affiliate_rebate_freeze_hours ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'affiliate_rebate_freeze_hours'], Number($event.target.value))}} />
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.freezeHoursDesc')}</p>
                              </div>
                              <div>
                                <label className="input-label">{t('admin.settings.features.affiliate.durationDays')}</label>
                                <input className="input"
                                  type="number"
                                  step="1"
                                  min="0"
                                  max="3650"
                                  value={form.affiliate_rebate_duration_days ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'affiliate_rebate_duration_days'], Number($event.target.value))}} />
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.durationDaysDesc')}</p>
                              </div>
                              <div>
                                <label className="input-label">{t('admin.settings.features.affiliate.perInviteeCap')}</label>
                                <input className="input"
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={form.affiliate_rebate_per_invitee_cap ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'affiliate_rebate_per_invitee_cap'], Number($event.target.value))}} />
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.perInviteeCapDesc')}</p>
                              </div>
                              <div className="border-t border-[var(--surface-edge)] pt-6">
                                <div className="mb-3 flex items-center justify-between">
                                  <div>
                                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.settings.features.affiliate.customUsers.title')}</h3>
                                    <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.features.affiliate.customUsers.description')}</p>
                                  </div>
                                  <button className="btn btn-primary btn-sm" type="button" onClick={() => openAffiliateModal(null)}>{" + "}{t('admin.settings.features.affiliate.customUsers.addButton')}</button>
                                </div>
                                <div className="mb-3 flex items-center gap-2">
                                  <input className="input flex-1"
                                    type="text"
                                    placeholder={t('admin.settings.features.affiliate.customUsers.searchPlaceholder')}
                                    onInput={onAffiliateSearchInput}
                                    value={affiliateState.search ?? ''}
                                    onChange={($event: any) => { updatePath(['affiliateState', 'search'], $event.target.value)}} />
                                  {affiliateState.selected.length > 0 ? <button className="btn btn-secondary btn-sm" type="button" onClick={openAffiliateBatchModal}>
                                      {t('admin.settings.features.affiliate.customUsers.batchButton', { count: affiliateState.selected.length })}
                                    </button> : null}
                                </div>
                                <div className="record-table-scroll overflow-x-auto surface-subcard">
                                  <table className="record-table record-table-cards record-table-compact min-w-[680px] divide-y divide-[var(--surface-edge)]">
                                    <thead>
                                      <tr>
                                        <th className="px-3 py-2 text-left">
                                          <input type="checkbox"
                                            checked={affiliateState.entries.length > 0 && affiliateState.selected.length === affiliateState.entries.length}
                                            onChange={toggleAffiliateSelectAll} />
                                        </th>
                                        <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.settings.features.affiliate.customUsers.col.email')}</th>
                                        <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.settings.features.affiliate.customUsers.col.username')}</th>
                                        <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.settings.features.affiliate.customUsers.col.code')}</th>
                                        <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.settings.features.affiliate.customUsers.col.rate')}</th>
                                        <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.settings.features.affiliate.customUsers.col.actions')}</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--surface-edge)]">
                                      {affiliateState.loading ? <tr>
                                          <td className="px-3 py-6 text-center text-sm surface-muted" colSpan={6}>{t('common.loading')}</td>
                                        </tr> : affiliateState.entries.length === 0 ? <tr>
                                          <td className="px-3 py-6 text-center text-sm surface-muted" colSpan={6}>{t('admin.settings.features.affiliate.customUsers.empty')}</td>
                                        </tr> : null}
                                      {((affiliateState.entries) || []).map((entry) => (<tr key={entry.user_id}>
                                          <td data-check className="px-3 py-2">
                                            <input type="checkbox"
                                              checked={affiliateState.selected.includes(entry.user_id)}
                                              onChange={() => toggleAffiliateSelect(entry.user_id)} />
                                          </td>
                                          <td data-label={t('admin.settings.features.affiliate.customUsers.col.email')} data-primary className="px-3 py-2 text-sm text-gray-900 dark:text-white">{entry.email}</td>
                                          <td data-label={t('admin.settings.features.affiliate.customUsers.col.username')} className="px-3 py-2 text-sm surface-muted">{entry.username}</td>
                                          <td data-label={t('admin.settings.features.affiliate.customUsers.col.code')} className="px-3 py-2 text-sm font-mono">
                                            {entry.aff_code}
                                            {" "}
                                            {entry.aff_code_custom ? <span className="ml-1 inline-block rounded bg-primary-100/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{t('admin.settings.features.affiliate.customUsers.customBadge')}</span> : null}
                                          </td>
                                          <td data-label={t('admin.settings.features.affiliate.customUsers.col.rate')} className="px-3 py-2 text-sm">
                                            {entry.aff_rebate_rate_percent != null ? <span>{entry.aff_rebate_rate_percent}%</span> : <span className="surface-muted">{t('admin.settings.features.affiliate.customUsers.useGlobal')}</span>}
                                          </td>
                                          <td data-actions className="px-3 py-2 text-sm">
                                            <div className="flex items-center gap-2">
                                              <button className="text-primary-600 hover:underline surface-control"
                                                type="button"
                                                onClick={() => openAffiliateModal(entry)}>{t('common.edit')}</button>
                                              <button className="text-red-600 hover:underline surface-control"
                                                type="button"
                                                onClick={() => askResetAffiliateUser(entry)}>{t('common.delete')}</button>
                                            </div>
                                          </td>
                                        </tr>))}
                                    </tbody>
                                  </table>
                                </div>
                                {affiliateState.total > affiliateState.pageSize ? <Pagination className="mt-3"
                                    embedded
                                    total={affiliateState.total}
                                    page={affiliateState.page}
                                    pageSize={affiliateState.pageSize}
                                    showPageSizeSelector={false}
                                    disabled={affiliateState.loading}
                                    onPageChange={changeAffiliatePage}
                                    renderInfo={<Fragment>{t('admin.settings.features.affiliate.customUsers.totalLabel', { total: affiliateState.total })}</Fragment>} /> : null}
                              </div>
                            </div> : null}
                        </div>
                      </div>
                      {affiliateModal.open ? <div className="fixed inset-0 z-50 flex items-center justify-center p-4 surface-overlay"
                          onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; closeAffiliateModal() }}>
                          <div className="w-full max-w-md rounded-lg surface-inset p-6 shadow-xl">
                            <h3 className="mb-4 text-lg font-semibold">
                              {affiliateModal.mode === 'add' ? t('admin.settings.features.affiliate.modal.addTitle') : t('admin.settings.features.affiliate.modal.editTitle')}
                            </h3>
                            <div className="space-y-4">
                              {affiliateModal.mode === 'add' ? <div>
                                  <label className="input-label">{t('admin.settings.features.affiliate.modal.userLabel')}</label>
                                  {affiliateModal.selectedUser ? <div className="flex items-center justify-between rounded-lg border border-primary-200 bg-primary-50/[0.15] px-3 py-2 dark:border-primary-700/50 dark:bg-primary-900/20">
                                      <div className="text-sm">
                                        <span className="font-medium text-gray-900 dark:text-white">{affiliateModal.selectedUser.email}</span>
                                        <span className="ml-1 text-xs surface-muted">({affiliateModal.selectedUser.username})</span>
                                      </div>
                                      <button className="text-lg leading-none hover:text-red-600 surface-control surface-muted"
                                        type="button"
                                        title={t('admin.settings.features.affiliate.modal.changeUser')}
                                        onClick={clearSelectedAffiliateUser}>{" × "}</button>
                                    </div> : <Fragment><input className="input"
                                        type="text"
                                        placeholder={t('admin.settings.features.affiliate.modal.userPlaceholder')}
                                        value={affiliateModal.userQuery ?? ''}
                                        onChange={($event: any) => { updatePath(['affiliateModal', 'userQuery'], $event.target.value); onAffiliateUserSearchInput($event.target.value) }} />{affiliateModal.userResults.length > 0 ? <div className="mt-1 max-h-40 overflow-y-auto rounded border border-[var(--surface-edge)]">
                                          {((affiliateModal.userResults) || []).map((u) => (<button className="w-full px-3 py-1.5 text-left text-sm hover:surface-hover surface-control"
                                              type="button"
                                              onClick={() => selectAffiliateUser(u)}
                                              key={u.id}>{u.email}{" "}<span className="text-xs surface-muted">({u.username})</span></button>))}
                                        </div> : null}</Fragment>}
                                </div> : <div>
                                  <label className="input-label">{t('admin.settings.features.affiliate.modal.userLabel')}</label>
                                  <input className="input" type="text" value={affiliateModal.editingEntry ? affiliateModal.editingEntry.email : ''} disabled />
                                </div>}
                              <div>
                                <label className="input-label">{t('admin.settings.features.affiliate.modal.codeLabel')}</label>
                                <input className="input font-mono"
                                  type="text"
                                  placeholder={t('admin.settings.features.affiliate.modal.codePlaceholder')}
                                  maxLength={32}
                                  value={affiliateModal.code ?? ''}
                                  onChange={($event: any) => { updatePath(['affiliateModal', 'code'], $event.target.value)}} />
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.modal.codeHint')}</p>
                              </div>
                              <div>
                                <label className="input-label">{t('admin.settings.features.affiliate.modal.rateLabel')}</label>
                                <div className="relative">
                                  <input className="input pr-8"
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    placeholder={t('admin.settings.features.affiliate.modal.ratePlaceholder')}
                                    value={affiliateModal.rate ?? ''}
                                    onChange={($event: any) => { const raw = $event.target.value; updatePath(['affiliateModal', 'rate'], raw === '' ? '' : Number(raw))}} />
                                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 surface-muted">%</span>
                                </div>
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.features.affiliate.modal.rateHint')}</p>
                              </div>
                            </div>
                            <div className="mt-6 flex items-center justify-between gap-3">
                              {!affiliateModalCanSubmit ? <p className="text-xs surface-muted">{t('admin.settings.features.affiliate.modal.errorEmpty')}</p> : <span></span>}
                              <div className="flex gap-2">
                                <button className="btn btn-secondary" type="button" onClick={closeAffiliateModal}>{t('common.cancel')}</button>
                                <button className="btn btn-primary"
                                  type="button"
                                  disabled={affiliateModal.saving || !affiliateModalCanSubmit}
                                  onClick={submitAffiliateModal}>{affiliateModal.saving ? t('common.saving') : t('common.save')}</button>
                              </div>
                            </div>
                          </div>
                        </div> : null}
                      {affiliateBatchModal.open ? <div className="fixed inset-0 z-50 flex items-center justify-center p-4 surface-overlay"
                          onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; updatePath(['affiliateBatchModal', 'open'], false)}}>
                          <div className="w-full max-w-md rounded-lg surface-inset p-6 shadow-xl">
                            <h3 className="mb-4 text-lg font-semibold">
                              {t('admin.settings.features.affiliate.batchModal.title', { count: affiliateState.selected.length })}
                            </h3>
                            <p className="mb-4 text-sm surface-muted">{t('admin.settings.features.affiliate.batchModal.hint')}</p>
                            <div className="relative">
                              <input className="input pr-8"
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                placeholder={t('admin.settings.features.affiliate.batchModal.placeholder')}
                                value={affiliateBatchModal.rate ?? ''}
                                onChange={($event: any) => { const raw = $event.target.value; updatePath(['affiliateBatchModal', 'rate'], raw === '' ? '' : Number(raw))}} />
                              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 surface-muted">%</span>
                            </div>
                            <p className="mt-2 text-xs surface-muted">{t('admin.settings.features.affiliate.batchModal.clearHint')}</p>
                            <div className="mt-6 flex justify-end gap-2">
                              <button className="btn btn-secondary" type="button" onClick={() => updatePath(['affiliateBatchModal', 'open'], false)}>{t('common.cancel')}</button>
                              <button className="btn btn-primary" type="button" disabled={affiliateBatchModal.saving} onClick={submitAffiliateBatchModal}>{affiliateBatchModal.saving ? t('common.saving') : t('common.save')}</button>
                            </div>
                          </div>
                        </div> : null}
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'payment') ? undefined : 'none' })}>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.payment.title")}</h2>
                            <p className="mt-1 text-sm surface-muted">
                              {t("admin.settings.payment.description")}
                              {" "}
                              <a className="ml-2 inline-flex items-center text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
                                href={paymentGuideHref}
                                target="_blank"
                                rel="noopener noreferrer">
                                <svg className="mr-0.5 h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path>
                                </svg>
                                {" "}
                                {t("admin.settings.payment.configGuide")}
                              </a>
                            </p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.payment.enabled")}</label>
                              <p className="text-sm surface-muted">{t("admin.settings.payment.enabledHint")}</p>
                            </div>
                            <Toggle modelValue={form.payment_enabled} onChange={(v: any) => { updatePath(['form', 'payment_enabled'], v)}} />
                          </div>
                          {form.payment_enabled ? <Fragment><div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.productNamePrefix")}</label>
                                  <input className="input"
                                    type="text"
                                    placeholder="Sub2API Plus"
                                    value={form.payment_product_name_prefix ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'payment_product_name_prefix'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.productNameSuffix")}</label>
                                  <input className="input"
                                    type="text"
                                    placeholder="CNY"
                                    value={form.payment_product_name_suffix ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'payment_product_name_suffix'], $event.target.value)}} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.preview")}</label>
                                  <div className="surface-subcard px-3 py-2 text-sm surface-muted">
                                    {(form.payment_product_name_prefix || "Sub2API Plus") +
                              " 100 " +
                              (form.payment_product_name_suffix || "CNY")}
                                  </div>
                                </div>
                              </div><div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.minAmount")}</label>
                                  <input className="input"
                                    value={form.payment_min_amount || ''}
                                    onInput={($event: any) => updatePath(['form', 'payment_min_amount'], parseFloat(
                                  ($event.target as HTMLInputElement).value,
                                ) || 0)}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder={t('admin.settings.payment.noLimit')} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.maxAmount")}</label>
                                  <input className="input"
                                    value={form.payment_max_amount || ''}
                                    onInput={($event: any) => updatePath(['form', 'payment_max_amount'], parseFloat(
                                  ($event.target as HTMLInputElement).value,
                                ) || 0)}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder={t('admin.settings.payment.noLimit')} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.dailyLimit")}</label>
                                  <input className="input"
                                    value={form.payment_daily_limit || ''}
                                    onInput={($event: any) => updatePath(['form', 'payment_daily_limit'], parseFloat(
                                  ($event.target as HTMLInputElement).value,
                                ) || 0)}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder={t('admin.settings.payment.noLimit')} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.balanceRechargeMultiplier")}</label>
                                  <input className="input"
                                    value={form.payment_balance_recharge_multiplier || ''}
                                    onInput={($event: any) => updatePath(['form', 'payment_balance_recharge_multiplier'], parseFloat(
                                  ($event.target as HTMLInputElement).value,
                                ) || 1)}
                                    type="number"
                                    step="0.000001"
                                    min="0.000001" />
                                  <p className="mt-0.5 text-xs surface-muted">
                                    {t(
                                "admin.settings.payment.balanceRechargeMultiplierHint",
                              )}
                                  </p>
                                  <p className="mt-1 text-xs font-medium text-primary-600 dark:text-primary-400">
                                    {t("admin.settings.payment.balanceRechargePreview", {
                                usd: formatBalanceRechargeMultiplier(
                                  Number(form.payment_balance_recharge_multiplier) ||
                                    1,
                                ),
                              })}
                                  </p>
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.subscriptionUsdToCnyRate")}</label>
                                  <input className="input"
                                    value={form.payment_subscription_usd_to_cny_rate || ''}
                                    onInput={($event: any) => updatePath(['form', 'payment_subscription_usd_to_cny_rate'], parseFloat(
                                  ($event.target as HTMLInputElement).value,
                                ) || 0)}
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder={t(
                                'admin.settings.payment.subscriptionUsdToCnyRateDisabled',
                              )} />
                                  <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.payment.subscriptionUsdToCnyRateHint")}</p>
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.rechargeFeeRate")}</label>
                                  <div className="relative">
                                    <input className="input pr-8"
                                      value={form.payment_recharge_fee_rate ?? ''}
                                      onInput={($event: any) => updatePath(['form', 'payment_recharge_fee_rate'], Math.min(
                                  100,
                                  Math.max(
                                    0,
                                    Math.round(
                                      parseFloat(
                                        ($event.target as HTMLInputElement).value ||
                                          '0',
                                      ) * 100,
                                    ) / 100,
                                  ),
                                ))}
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      max="100" />
                                    <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 surface-muted">%</span>
                                  </div>
                                  <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.payment.rechargeFeeRateHint")}</p>
                                  {(Number(form.payment_recharge_fee_rate) || 0) > 0 ? <p className="mt-1 text-xs font-medium text-primary-600 dark:text-primary-400">
                                      {t("admin.settings.payment.rechargeFeePreview", {
                                fee: (
                                  Number(form.payment_recharge_fee_rate) || 0
                                ).toFixed(2),
                              })}
                                    </p> : null}
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.orderTimeout")}{" "}<span className="text-red-500">*</span></label>
                                  <input className="input"
                                    type="number"
                                    min="1"
                                    required
                                    value={form.payment_order_timeout_minutes ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'payment_order_timeout_minutes'], Number($event.target.value))}} />
                                  <p className="mt-0.5 text-xs surface-muted">{t("admin.settings.payment.orderTimeoutHint")}</p>
                                </div>
                              </div><div className="flex flex-wrap items-end gap-4">
                                <div className="w-28">
                                  <label className="input-label">{t("admin.settings.payment.maxPendingOrders")}</label>
                                  <input className="input"
                                    type="number"
                                    min="1"
                                    value={form.payment_max_pending_orders ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'payment_max_pending_orders'], Number($event.target.value))}} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.loadBalanceStrategy")}</label>
                                  <Select className="w-40"
                                    options={loadBalanceOptions}
                                    value={form.payment_load_balance_strategy}
                                    onChange={(v: any) => { updatePath(['form', 'payment_load_balance_strategy'], v)}} />
                                </div>
                                <div className="min-w-0 max-w-full">
                                  <label className="input-label">{t("admin.settings.payment.cancelRateLimit")}</label>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Toggle modelValue={form.payment_cancel_rate_limit_enabled}
                                      onChange={(v: any) => { updatePath(['form', 'payment_cancel_rate_limit_enabled'], v)}} />
                                    <Select className="w-32"
                                      options={cancelRateLimitModeOptions}
                                      disabled={!form.payment_cancel_rate_limit_enabled}
                                      value={form.payment_cancel_rate_limit_window_mode}
                                      onChange={(v: any) => { updatePath(['form', 'payment_cancel_rate_limit_window_mode'], v)}} />
                                    <span className={cls([
                                'text-sm whitespace-nowrap',
                                form.payment_cancel_rate_limit_enabled
                                  ? 'surface-muted'
                                  : 'text-gray-400 dark:text-gray-600',
                              ])}>{t("admin.settings.payment.cancelRateLimitEvery")}</span>
                                    <input className="input w-14 text-center"
                                      type="number"
                                      min="1"
                                      required
                                      disabled={!form.payment_cancel_rate_limit_enabled}
                                      value={form.payment_cancel_rate_limit_window ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'payment_cancel_rate_limit_window'], Number($event.target.value))}} />
                                    <Select className="w-32"
                                      options={cancelRateLimitUnitOptions}
                                      disabled={!form.payment_cancel_rate_limit_enabled}
                                      value={form.payment_cancel_rate_limit_unit}
                                      onChange={(v: any) => { updatePath(['form', 'payment_cancel_rate_limit_unit'], v)}} />
                                    <span className={cls([
                                'text-sm whitespace-nowrap',
                                form.payment_cancel_rate_limit_enabled
                                  ? 'surface-muted'
                                  : 'text-gray-400 dark:text-gray-600',
                              ])}>{t("admin.settings.payment.cancelRateLimitAllowMax")}</span>
                                    <input className="input w-14 text-center"
                                      type="number"
                                      min="1"
                                      required
                                      disabled={!form.payment_cancel_rate_limit_enabled}
                                      value={form.payment_cancel_rate_limit_max ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'payment_cancel_rate_limit_max'], Number($event.target.value))}} />
                                    <span className={cls([
                                'text-sm whitespace-nowrap',
                                form.payment_cancel_rate_limit_enabled
                                  ? 'surface-muted'
                                  : 'text-gray-400 dark:text-gray-600',
                              ])}>{t("admin.settings.payment.cancelRateLimitTimes")}</span>
                                  </div>
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.alipayForceQRCode")}</label>
                                  <div className="flex items-center gap-2">
                                    <Toggle modelValue={!!form.payment_alipay_force_qrcode}
                                      onChange={($event: any) => updatePath(['form', 'payment_alipay_force_qrcode'], $event)} />
                                    <span className="text-sm surface-muted">{t("admin.settings.payment.alipayForceQRCodeHint")}</span>
                                  </div>
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.alipayMobilePrecreateDeepLink")}</label>
                                  <div className="flex items-center gap-2">
                                    <Toggle modelValue={!!form.payment_alipay_mobile_precreate_deep_link}
                                      onChange={($event: any) => updatePath(['form', 'payment_alipay_mobile_precreate_deep_link'], $event)} />
                                    <span className="text-sm surface-muted">{t("admin.settings.payment.alipayMobilePrecreateDeepLinkHint")}</span>
                                  </div>
                                </div>
                              </div><div>
                                <label className="input-label">{t("admin.settings.payment.enabledPaymentTypes")}</label>
                                <div className="mt-1.5 flex flex-wrap gap-2">
                                  {((allPaymentTypes) || []).map((pt) => (<button className={cls([
                              'rounded-lg border px-3 py-1.5 text-sm font-medium transition-all',
                              isPaymentTypeEnabled(pt.value)
                                ? 'border-primary-500 bg-primary-500 text-white shadow-sm'
                                : 'border-[var(--surface-edge)] surface-inset text-gray-600 hover:border-gray-400 hover:surface-hover dark:text-gray-300 dark:hover:border-dark-500',
                            ])}
                                      type="button"
                                      onClick={() => togglePaymentType(pt.value)}
                                      key={pt.value}>{pt.label}</button>))}
                                </div>
                                <p className="mt-2 text-xs surface-muted">
                                  {t("admin.settings.payment.enabledPaymentTypesHint")}
                                  {" "}
                                  <a className="ml-1 text-primary-500 hover:text-primary-600 dark:text-primary-400 dark:hover:text-primary-300"
                                    href={paymentMethodsHref}
                                    target="_blank"
                                    rel="noopener noreferrer">
                                    {t("admin.settings.payment.findProvider")}
                                    {" "}
                                    <svg className="mb-0.5 ml-0.5 inline h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path>
                                    </svg>
                                  </a>
                                </p>
                              </div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.helpImage")}</label>
                                  <ImageUpload uploadLabel={t('admin.settings.site.uploadImage')}
                                    removeLabel={t('admin.settings.site.remove')}
                                    value={form.payment_help_image_url}
                                    onChange={(v: any) => { updatePath(['form', 'payment_help_image_url'], v)}} />
                                </div>
                                <div>
                                  <label className="input-label">{t("admin.settings.payment.helpText")}</label>
                                  <textarea className="input"
                                    rows={3}
                                    placeholder={t('admin.settings.payment.helpTextPlaceholder')}
                                    value={form.payment_help_text ?? ''}
                                    onChange={($event: any) => { updatePath(['form', 'payment_help_text'], $event.target.value)}}></textarea>
                                </div>
                              </div></Fragment> : null}
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h2 className="text-lg font-semibold">{t('featureExtensions.purchaseSettings')}</h2>
                            <p className="mt-1 text-sm surface-muted">{t('featureExtensions.purchaseSettingsHint')}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          <div className="flex items-center justify-between">
                            <label className="input-label">{t('featureExtensions.purchaseEnabled')}</label>
                            <Toggle modelValue={form.payment_redeem_purchase_enabled} onChange={(v: any) => { updatePath(['form', 'payment_redeem_purchase_enabled'], v)}} />
                          </div>
                          <div>
                            <label className="input-label" htmlFor="redeem-purchase-url">{t('featureExtensions.purchaseURL')}</label>
                            <input className="input"
                              id="redeem-purchase-url"
                              type="url"
                              placeholder="https://"
                              value={form.payment_redeem_purchase_url ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'payment_redeem_purchase_url'], $event.target.value)}} />
                          </div>
                          <div>
                            <label className="input-label">{t('featureExtensions.purchaseMode')}</label>
                            <Select options={[{ value: 'new_tab', label: t('featureExtensions.newTab') }, { value: 'iframe', label: t('featureExtensions.iframe') }]}
                              value={form.payment_redeem_purchase_mode}
                              onChange={(v: any) => { updatePath(['form', 'payment_redeem_purchase_mode'], v)}} />
                          </div>
                        </div>
                      </div>
                      {form.payment_enabled ? <RechargeBonusTierEditor
                        modelValue={form.payment_recharge_bonus_tiers}
                        mode={form.payment_recharge_bonus_mode}
                        notice={form.payment_recharge_bonus_notice}
                        onUpdateModelValue={(v: any) => { updatePath(['form', 'payment_recharge_bonus_tiers'], v)}}
                        onUpdateMode={(v: any) => { updatePath(['form', 'payment_recharge_bonus_mode'], v)}}
                        onUpdateNotice={(v: any) => { updatePath(['form', 'payment_recharge_bonus_notice'], v)}} /> : null}
                      {form.payment_enabled ? <PaymentProviderList providers={providers}
                          loading={providersLoading}
                          canCreate={hasAnyPaymentTypeEnabled}
                          enabledPaymentTypes={form.payment_enabled_types}
                          allPaymentTypes={allPaymentTypes}
                          redirectLabel={t('admin.settings.payment.easypayRedirect')}
                          onRefresh={loadProviders}
                          onCreate={openCreateProvider}
                          onEdit={openEditProvider}
                          onDelete={confirmDeleteProvider}
                          onToggleField={handleToggleField}
                          onToggleType={handleToggleType}
                          onReorder={handleReorderProviders} /> : null}
                    </div>
                    <div className="space-y-6" style={sty({ display: (activeTab === 'email') ? undefined : 'none' })}>
                      {!form.email_verify_enabled ? <div className="card workspace-shell">
                          <div className="section-body">
                            <div className="flex items-start gap-3">
                              <Icon className="mt-0.5 shrink-0 surface-muted" name="mail" size="md" />
                              <div>
                                <h3 className="font-medium text-gray-900 dark:text-white">{t("admin.settings.emailTabDisabledTitle")}</h3>
                                <p className="mt-1 text-sm surface-muted">{t("admin.settings.emailTabDisabledHint")}</p>
                              </div>
                            </div>
                          </div>
                        </div> : null}
                      {form.email_verify_enabled ? <div className="card workspace-shell">
                          <div className="flex items-center justify-between section-head">
                            <div>
                              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.smtp.title")}</h2>
                              <p className="mt-1 text-sm surface-muted">{t("admin.settings.smtp.description")}</p>
                            </div>
                            <button className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={testSmtpConnection}
                              disabled={testingSmtp || loadFailed}>
                              {testingSmtp ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75"
                                    fill="currentColor"
                                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg> : null}
                              {testingSmtp
                          ? t("admin.settings.smtp.testing")
                          : t("admin.settings.smtp.testConnection")}
                            </button>
                          </div>
                          <div className="section-body space-y-6">
                            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.smtp.host")}</label>
                                <input className="input"
                                  type="text"
                                  placeholder={t('admin.settings.smtp.hostPlaceholder')}
                                  value={form.smtp_host ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'smtp_host'], $event.target.value)}} />
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.smtp.port")}</label>
                                <input className="input"
                                  type="number"
                                  min="1"
                                  max="65535"
                                  placeholder={t('admin.settings.smtp.portPlaceholder')}
                                  value={form.smtp_port ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'smtp_port'], Number($event.target.value))}} />
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.smtp.username")}</label>
                                <input className="input"
                                  type="text"
                                  placeholder={t('admin.settings.smtp.usernamePlaceholder')}
                                  value={form.smtp_username ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'smtp_username'], $event.target.value)}} />
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.smtp.password")}</label>
                                <input className="input"
                                  type="password"
                                  autoComplete="new-password"
                                  autoCapitalize="off"
                                  spellCheck="false"
                                  onKeyDown={() => update({ smtpPasswordManuallyEdited: true })}
                                  onPaste={() => update({ smtpPasswordManuallyEdited: true })}
                                  placeholder={form.smtp_password_configured
                              ? t('admin.settings.smtp.passwordConfiguredPlaceholder')
                              : t('admin.settings.smtp.passwordPlaceholder')}
                                  value={form.smtp_password ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'smtp_password'], $event.target.value)}} />
                                <p className="mt-1.5 text-xs surface-muted">
                                  {form.smtp_password_configured
                              ? t("admin.settings.smtp.passwordConfiguredHint")
                              : t("admin.settings.smtp.passwordHint")}
                                </p>
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.smtp.fromEmail")}</label>
                                <input className="input"
                                  type="email"
                                  placeholder={t('admin.settings.smtp.fromEmailPlaceholder')}
                                  value={form.smtp_from_email ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'smtp_from_email'], $event.target.value)}} />
                              </div>
                              <div>
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.smtp.fromName")}</label>
                                <input className="input"
                                  type="text"
                                  placeholder={t('admin.settings.smtp.fromNamePlaceholder')}
                                  value={form.smtp_from_name ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'smtp_from_name'], $event.target.value)}} />
                              </div>
                            </div>
                            <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                              <div>
                                <label className="font-medium text-gray-900 dark:text-white">{t("admin.settings.smtp.useTls")}</label>
                                <p className="text-sm surface-muted">{t("admin.settings.smtp.useTlsHint")}</p>
                              </div>
                              <Toggle modelValue={form.smtp_use_tls} onChange={(v: any) => { updatePath(['form', 'smtp_use_tls'], v)}} />
                            </div>
                          </div>
                        </div> : null}
                      {form.email_verify_enabled ? <div className="card workspace-shell">
                          <div className="section-head">
                            <div className="card-header-stack">
                              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("admin.settings.testEmail.title")}</h2>
                              <p className="mt-1 text-sm surface-muted">{t("admin.settings.testEmail.description")}</p>
                            </div>
                          </div>
                          <div className="section-body">
                            <div className="flex min-w-0 flex-wrap items-end gap-4">
                              <div className="min-w-0 basis-full sm:flex-1">
                                <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.testEmail.recipientEmail")}</label>
                                <input className="input"
                                  type="email"
                                  placeholder={t('admin.settings.testEmail.recipientEmailPlaceholder')}
                                  value={testEmailAddress ?? ''}
                                  onChange={($event: any) => { update({ testEmailAddress: $event.target.value })}} />
                              </div>
                              <button className="btn btn-secondary"
                                type="button"
                                onClick={sendTestEmail}
                                disabled={sendingTestEmail || !testEmailAddress || loadFailed}>
                                {sendingTestEmail ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75"
                                      fill="currentColor"
                                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                  </svg> : null}
                                {sendingTestEmail
                            ? t("admin.settings.testEmail.sending")
                            : t("admin.settings.testEmail.sendTestEmail")}
                              </button>
                            </div>
                          </div>
                        </div> : null}
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h3 className="text-base font-medium text-gray-900 dark:text-white">{t("admin.settings.subscriptionExpiryNotify.title")}</h3>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.subscriptionExpiryNotify.description")}</p>
                          </div>
                        </div>
                        <div className="section-body">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <label className="mb-0 block text-sm font-medium surface-muted">{t("admin.settings.subscriptionExpiryNotify.enabled")}</label>
                              <p className="mt-1 text-xs surface-muted">{t("admin.settings.subscriptionExpiryNotify.enabledHint")}</p>
                            </div>
                            <Toggle modelValue={form.subscription_expiry_notify_enabled}
                              onChange={(v: any) => { updatePath(['form', 'subscription_expiry_notify_enabled'], v)}} />
                          </div>
                        </div>
                      </div>
                      <EmailTemplateEditor />
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h3 className="text-base font-medium text-gray-900 dark:text-white">{t("admin.settings.balanceNotify.title")}</h3>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.balanceNotify.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          <div className="flex items-center justify-between">
                            <label className="mb-0 block text-sm font-medium surface-muted">{t("admin.settings.balanceNotify.enabled")}</label>
                            <Toggle modelValue={form.balance_low_notify_enabled} onChange={(v: any) => { updatePath(['form', 'balance_low_notify_enabled'], v)}} />
                          </div>
                          {form.balance_low_notify_enabled ? <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.balanceNotify.threshold")}</label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                                <input className="input pl-7"
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={form.balance_low_notify_threshold ?? ''}
                                  onChange={($event: any) => { updatePath(['form', 'balance_low_notify_threshold'], Number($event.target.value))}} />
                              </div>
                              <p className="mt-1 text-xs surface-muted">{t("admin.settings.balanceNotify.thresholdHint")}</p>
                            </div> : null}
                          <div>
                            <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.balanceNotify.rechargeUrl")}</label>
                            <input className="input"
                              type="url"
                              placeholder={currentOrigin}
                              value={form.balance_low_notify_recharge_url ?? ''}
                              onChange={($event: any) => { updatePath(['form', 'balance_low_notify_recharge_url'], $event.target.value)}} />
                            <p className="mt-1 text-xs surface-muted">{t("admin.settings.balanceNotify.rechargeUrlHint")}</p>
                          </div>
                        </div>
                      </div>
                      <div className="card workspace-shell">
                        <div className="section-head">
                          <div className="card-header-stack">
                            <h3 className="text-base font-medium text-gray-900 dark:text-white">{t("admin.settings.quotaNotify.title")}</h3>
                            <p className="mt-1 text-sm surface-muted">{t("admin.settings.quotaNotify.description")}</p>
                          </div>
                        </div>
                        <div className="section-body space-y-4">
                          <div className="flex items-center justify-between">
                            <label className="mb-0 block text-sm font-medium surface-muted">{t("admin.settings.quotaNotify.enabled")}</label>
                            <Toggle modelValue={form.account_quota_notify_enabled} onChange={(v: any) => { updatePath(['form', 'account_quota_notify_enabled'], v)}} />
                          </div>
                          {form.account_quota_notify_enabled ? <div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.quotaNotify.emails")}</label>
                              <div className="space-y-2">
                                {((form.account_quota_notify_emails ||
                          []) || []).map((entry, index) => (<div className="flex items-center gap-2" key={index}>
                                    <Toggle modelValue={!entry.disabled} aria-label={entry.email} onChange={($event: any) => updatePath(['form', 'account_quota_notify_emails', index, 'disabled'], !$event)} />
                                    <input className="input flex-1"
                                      type="email"
                                      placeholder={t('admin.settings.quotaNotify.emailPlaceholder')}
                                      value={entry.email ?? ''}
                                      onChange={($event: any) => { updatePath(['form', 'account_quota_notify_emails', index, 'email'], $event.target.value)}} />
                                    <button className="btn btn-secondary px-2"
                                      onClick={() => removeIndexPath(['form', 'account_quota_notify_emails'], index)}
                                      type="button"><Icon className="h-4 w-4" name="x" size="xs" /></button>
                                  </div>))}
                                <button className="btn btn-secondary btn-sm" onClick={addQuotaNotifyEmail} type="button">{" + "}{t("admin.settings.quotaNotify.addEmail")}</button>
                              </div>
                              <p className="mt-1 text-xs surface-muted">{t("admin.settings.quotaNotify.emailsHint")}</p>
                            </div> : null}
                        </div>
                      </div>
                    </div>
                    <div style={sty({ display: (activeTab === 'identity') ? undefined : 'none' })}>
                      {identityTabVisited ? <OutboundIdentitySettings ref={bindOutboundIdentitySettings}
                          codex={<Fragment><CodexCLIRuntimeSettings /><div className="surface-subcard space-y-4 p-4">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <label className="text-sm font-medium surface-muted" htmlFor="codex-upstream-ws">{t('admin.settings.gatewayForwarding.codexUpstreamWS')}</label>
                                  <p className="mt-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexUpstreamWSHint')}</p>
                                </div>
                                <Toggle id="codex-upstream-ws"
                                  data-testid="codex-upstream-ws"
                                  modelValue={form.openai_codex_ws_enabled}
                                  onChange={(v: any) => { updatePath(['form', 'openai_codex_ws_enabled'], v)}} />
                              </div>
                              {form.openai_codex_ws_enabled && !form.openai_codex_ws_deployment_allowed ? <p className="text-xs text-amber-600 dark:text-amber-400">{t('admin.settings.gatewayForwarding.codexUpstreamWSDeploymentBlocked')}</p> : null}
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <label className="text-sm font-medium surface-muted" htmlFor="codex-http-ws">{t('admin.settings.gatewayForwarding.codexHTTPWS')}</label>
                                  <p className="mt-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexHTTPWSHint')}</p>
                                </div>
                                <Toggle id="codex-http-ws"
                                  disabled={!form.openai_codex_ws_enabled || !form.openai_codex_ws_deployment_allowed}
                                  data-testid="codex-http-ws"
                                  modelValue={form.openai_codex_http_ws_enabled}
                                  onChange={(v: any) => { updatePath(['form', 'openai_codex_http_ws_enabled'], v)}} />
                              </div>
                            </div><div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                <label className="text-sm font-medium surface-muted" htmlFor="codex-safety-buffering-suppressed">{t('admin.settings.gatewayForwarding.codexSafetyBufferingSuppressed')}</label>
                                <p className="mt-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexSafetyBufferingSuppressedHint')}</p>
                              </div>
                              <Toggle id="codex-safety-buffering-suppressed"
                                data-testid="codex-safety-buffering-suppressed"
                                modelValue={form.openai_codex_safety_buffering_suppressed}
                                onChange={(v: any) => { updatePath(['form', 'openai_codex_safety_buffering_suppressed'], v)}} />
                            </div><CodexErrorMessagesPanel /><div>
                              <label className="mb-2 block text-sm font-medium surface-muted">
                                {t(
                            "admin.settings.gatewayForwarding.openaiCodexUserAgent",
                          )}
                              </label>
                              <input className="input w-full font-mono text-sm"
                                type="text"
                                placeholder={t(
                            'admin.settings.gatewayForwarding.openaiCodexUserAgentPlaceholder',
                          )}
                                value={form.openai_codex_user_agent ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'openai_codex_user_agent'], $event.target.value)}} />
                              <p className="mt-1.5 text-xs surface-muted">
                                {t(
                            "admin.settings.gatewayForwarding.openaiCodexUserAgentHint",
                          )}
                              </p>
                            </div><div>
                              <label className="mb-2 block text-sm font-medium surface-muted">
                                {t(
                            "admin.settings.gatewayForwarding.openaiCodexEnvironmentTimezone",
                          )}
                              </label>
                              <Select options={codexTimezoneOptions}
                                searchable
                                value={form.openai_codex_environment_timezone}
                                onChange={(v: any) => { updatePath(['form', 'openai_codex_environment_timezone'], v)}} />
                              <p className="mt-1.5 text-xs surface-muted">
                                {t(
                            "admin.settings.gatewayForwarding.openaiCodexEnvironmentTimezoneHint",
                          )}
                              </p>
                            </div><div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.openaiCodexEgressCountry")}</label>
                              <Select options={codexEgressCountryOptions}
                                searchable
                                value={form.openai_codex_egress_country}
                                onChange={(v: any) => { updatePath(['form', 'openai_codex_egress_country'], v)}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.gatewayForwarding.openaiCodexEgressCountryHint")}</p>
                            </div><div>
                              <label className="mb-2 block text-sm font-medium surface-muted">{t("admin.settings.gatewayForwarding.codexResidency")}</label>
                              <Select options={codexResidencyOptions} value={form.codex_residency} onChange={(v: any) => { updatePath(['form', 'codex_residency'], v)}} />
                              <p className="mt-1.5 text-xs surface-muted">{t("admin.settings.gatewayForwarding.codexResidencyHint")}</p>
                            </div><div>
                              <label className="mb-2 block text-sm font-medium surface-muted">
                                {t(
                            "admin.settings.gatewayForwarding.openaiCodexClientVersion",
                          )}
                              </label>
                              <input className="input w-full font-mono text-sm"
                                type="text"
                                placeholder={t(
                            'admin.settings.gatewayForwarding.openaiCodexClientVersionPlaceholder',
                          )}
                                value={form.openai_codex_client_version ?? ''}
                                onChange={($event: any) => { updatePath(['form', 'openai_codex_client_version'], $event.target.value)}} />
                              <p className="mt-1.5 text-xs surface-muted">
                                {t(
                            "admin.settings.gatewayForwarding.openaiCodexClientVersionHint",
                          )}
                              </p>
                            </div>{codexEffectiveVersionLabel ? <p className="text-xs surface-muted">{codexEffectiveVersionLabel}</p> : null}</Fragment>} /> : null}
                    </div>
                    <div style={sty({ display: (activeTab === 'backup') ? undefined : 'none' })}><BackupSettings /></div>
                    <div style={sty({ display: (activeTab === 'imageTasks') ? undefined : 'none' })}><ImageTaskSettings /></div>
                  </div>
                  {(activeTab !== 'backup' && activeTab !== 'imageTasks') ? <div className="settings-save-dock"
                    data-test="settings-save-bar">
                    <span className="settings-save-hint">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                      <span>{t("admin.settings.saveHint")}</span>
                    </span>
                    <button className="btn btn-primary" type="submit" disabled={saving || loadFailed}>
                      {saving ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {saving
                      ? t("admin.settings.saving")
                      : t("admin.settings.saveSettings")}
                    </button>
                  </div> : null}
                </form>}
              <PaymentProviderDialog show={showProviderDialog}
                saving={providerSaving}
                editing={editingProvider}
                allKeyOptions={providerKeyOptions}
                enabledKeyOptions={enabledProviderKeyOptions}
                allPaymentTypes={allPaymentTypes}
                redirectLabel={t('admin.settings.payment.easypayRedirect')}
                onClose={() => update({ showProviderDialog: false })}
                onSave={handleSaveProvider}
                ref={bindProviderDialogRef} />
              <ConfirmDialog open={showDeleteProviderDialog}
                title={t('admin.settings.payment.deleteProvider')}
                message={t('admin.settings.payment.deleteProviderConfirm')}
                confirmText={t('common.delete')}
                danger
                onConfirm={handleDeleteProvider}
                onClose={() => update({ showDeleteProviderDialog: false })} />
              <ConfirmDialog open={affiliateConfirmDialog.show}
                title={affiliateConfirmDialog.title}
                message={affiliateConfirmDialog.message}
                confirmText={affiliateConfirmDialog.confirmText}
                danger
                onConfirm={handleAffiliateConfirm}
                onClose={cancelAffiliateConfirm} />
              <TotpStepUpDialog controller={settingsStepUp} />
            </div>
    </>
  )
}

export default function SettingsView(props: any) {
  const controller = useSettingsPageController(props)
  return <SettingsPageView props={props} controller={controller} />
}
