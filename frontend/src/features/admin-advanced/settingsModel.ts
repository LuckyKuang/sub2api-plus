import type { SystemSettings } from '@/api/admin/settings'
import type { LoginAgreementDocument } from '@/types'
import type { JsonObject } from './api'

export const SETTINGS_TABS = ['general', 'agreement', 'features', 'security', 'users', 'gateway', 'identity', 'payment', 'email', 'imageTasks', 'backup'] as const
export type SettingsTab = typeof SETTINGS_TABS[number]
export const SEPARATELY_OWNED_TABS = new Set<SettingsTab>(['imageTasks', 'backup'])

/** Settings responses can contain fields unknown to this client. Never discard them on save. */
export function mergeSettings(previous: JsonObject, loaded: JsonObject): JsonObject {
  return { ...previous, ...Object.fromEntries(Object.entries(loaded).filter(([, value]) => value !== null && value !== undefined)) }
}
export function globalSettingsPayload(settings: JsonObject): JsonObject {
  const payload: JsonObject = {}
  for (const [key, value] of Object.entries(settings)) {
    if (value === null || value === undefined) continue
    if (key === 'console_appearance' || isReadOnlySetting(key)) continue
    if (/^(?:image_task_storage|outbound_identity|openai_codex_client_version_effective)$/.test(key)) continue
    if (key === 'outbound_identity_defaults') continue
    payload[key] = value
  }
  return payload
}
export function isReadOnlySetting(key: string) {
  return /_configured$|^payment_visible_method_|^openai_advanced_scheduler_effective_|^openai_codex_(ws_deployment_allowed|client_version_(effective|source))$|^passkey_rp_(id|origins)$/.test(key)
}

export function settingsTabForKey(key: string): SettingsTab {
  if (/^login_agreement_/.test(key)) return 'agreement'
  if (/^(site_|backend_mode_|compact_home_|hide_ccs_|api_base_url|contact_info|doc_url|home_content|table_|custom_)/.test(key)) return 'general'
  if (/^(smtp_|email_template|balance_low_notify|subscription_expiry_notify|account_quota_notify)/.test(key)) return 'email'
  if (/^(payment_|recharge_|stripe_|paypal_|alipay_|wechat_pay|epay_)/.test(key)) return 'payment'
  if (/^(default_|auth_source_default_|async_image_user_)/.test(key)) return 'users'
  if (/^(registration_|email_verify|force_email_|frontend_url|invitation_|totp_|passkey_|step_up_|admin_api_|turnstile_|tencent_captcha_|aliyun_captcha_|security_|password_|session_|global_ip_|ip_access_|audit_log_|api_key_acl_|forwarded_client_|linuxdo_|oidc_|github_|google_|wechat_|dingtalk_)/.test(key)) return 'security'
  if (/^(model_plaza_|plugin_management_|quality_inspection_|model_quality_|openai_fast_|promo_code_|affiliate_|subscription_|channel_monitor_|available_channels_|risk_control_|ops_|web_search_)/.test(key)) return 'features'
  return 'gateway'
}

export function valueDraft(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value, null, 2)
}
export function parseValueDraft(value: unknown, text: string): unknown {
  if (typeof value === 'boolean') return text === 'true'
  if (typeof value === 'number') { const number = Number(text); if (!Number.isFinite(number)) throw new Error('Invalid number'); return number }
  if (typeof value === 'string' || value === null || value === undefined) return text
  try { return JSON.parse(text) as unknown } catch { throw new Error('Invalid JSON') }
}

// Labels for sections that still use individual field editors.
export const settingLabels: Readonly<Record<string, string>> = {
  site_name: 'site.siteName', site_subtitle: 'site.siteSubtitle', site_logo: 'site.siteLogo',
  api_base_url: 'site.apiBaseUrl', contact_info: 'site.contactInfo', doc_url: 'site.docUrl',
  home_content: 'site.homeContent', backend_mode_enabled: 'site.backendMode',
  table_default_page_size: 'site.tableDefaultPageSize', table_page_size_options: 'site.tablePageSizeOptions',
  custom_menu_items: 'customMenu.title', frontend_url: 'registration.frontendUrl',
  registration_enabled: 'registration.enableRegistration', email_verify_enabled: 'registration.emailVerification',
  registration_email_suffix_whitelist: 'registration.emailSuffixWhitelist',
  registration_email_domain_quota_enabled: 'registration.emailDomainQuota',
  invitation_code_enabled: 'registration.invitationCode', password_reset_enabled: 'registration.passwordReset',
  totp_enabled: 'registration.totp', passkey_enabled: 'security.passkey', step_up_enabled: 'security.stepUp',
  session_binding_enabled: 'security.sessionBinding', global_ip_access_control_enabled: 'ipAccessControl.title',
  payment_enabled: 'payment.enabled', payment_enabled_types: 'payment.enabledPaymentTypes',
  smtp_host: 'smtp.host', smtp_port: 'smtp.port', smtp_username: 'smtp.username',
  smtp_password: 'smtp.password', smtp_from_email: 'smtp.fromEmail', smtp_from_name: 'smtp.fromName',
  smtp_use_tls: 'smtp.useTls', model_plaza_enabled: 'features.modelPlaza.title',
  affiliate_enabled: 'features.affiliate.title', promo_code_enabled: 'features.promoCode.title',
  model_quality_inspection_enabled: 'features.qualityInspection.title',
  plugin_management_enabled: 'features.pluginManagement.title', channel_monitor_enabled: 'features.channelMonitor.title',
  available_channels_enabled: 'features.availableChannels.title', risk_control_enabled: 'features.riskControl.title',
  login_agreement_enabled: 'tabs.agreement', login_agreement_documents: 'fields.agreementDocuments',
  api_endpoint: 'fields.apiEndpoint', home_url: 'fields.homeUrl', version: 'fields.version',
  wechat_oauth_enabled: 'fields.wechatLogin', subscription_enabled: 'fields.subscriptions',
}

type SettingsDraft = JsonObject & Partial<Omit<SystemSettings, 'table_page_size_options' | 'table_default_page_size'>> & {
  table_page_size_options?: number[] | string
  table_default_page_size?: number | string
}

export interface SettingsEditorProps {
  draft: SettingsDraft
  edit: (patch: JsonObject) => void
}

type Translate = (key: string, values?: Record<string, string | number>) => string

export function initialSettings(loaded: JsonObject, t: Translate): SettingsDraft {
  const draft: SettingsDraft = mergeSettings({}, loaded)
  if (!draft.login_agreement_documents?.length) {
    draft.login_agreement_documents = [
      ['terms', 'terms'], ['usage-policy', 'usage'], ['supported-regions', 'regions'], ['service-specific-terms', 'service'],
    ].map(([id, key]) => ({ id, title: t('admin.settings.agreementEditor.' + key), content_md: '' }))
  }
  draft.login_agreement_updated_at ||= '2026-03-31'
  return draft
}

export function agreementSlug(doc: LoginAgreementDocument, index: number) {
  return (doc.id || doc.title || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
    .replace(/[-_]{2,}/g, '-').replace(/^[-_]+|[-_]+$/g, '') || 'doc-' + (index + 1)
}

export function prepareSettings(draft: SettingsDraft, saved: SettingsDraft, t: Translate) {
  const payload = globalSettingsPayload(draft)
  const ingress = (draft.gateway_ingress_timeouts ?? []).map(rule => ({ ...rule, domain: rule.domain.trim() }))
  if (ingress.some(rule => !rule.domain || !Number.isSafeInteger(rule.timeout_seconds) || rule.timeout_seconds < 1)) {
    throw new Error(t('admin.settings.gatewayIngressTimeouts.invalid'))
  }
  if (JSON.stringify(ingress) === JSON.stringify(saved.gateway_ingress_timeouts ?? [])) delete payload.gateway_ingress_timeouts
  else payload.gateway_ingress_timeouts = ingress

  const range = { min: 5, max: 1000 }
  const validSize = (n: number) => Number.isInteger(n) && n >= range.min && n <= range.max
  if (draft.table_default_page_size != null) {
    const size = Math.floor(Number(draft.table_default_page_size))
    if (!validSize(size)) throw new Error(t('admin.settings.site.tableDefaultPageSizeRangeError', range))
    payload.table_default_page_size = size
  }
  if (draft.table_page_size_options != null) {
    const sizes = String(draft.table_page_size_options).split(',').map(part => part.trim()).filter(Boolean).map(Number)
    if (!sizes.length || !sizes.every(validSize)) throw new Error(t('admin.settings.site.tablePageSizeOptionsFormatError', range))
    payload.table_page_size_options = [...new Set(sizes)].sort((a, b) => a - b)
  }

  const documents = (draft.login_agreement_documents ?? []).map((doc, index) => ({
    id: agreementSlug(doc, index), title: doc.title?.trim() ?? '', content_md: doc.content_md?.trim() ?? '',
  })).filter(doc => doc.title || doc.content_md)
  if (draft.login_agreement_enabled && !documents.length) throw new Error(t('admin.settings.agreementEditor.required'))
  const seen = new Set<string>()
  for (const doc of documents) {
    if (!doc.title) throw new Error(t('admin.settings.agreementEditor.emptyTitle'))
    if (seen.has(doc.id)) throw new Error(t('admin.settings.agreementEditor.duplicate', { id: doc.id }))
    seen.add(doc.id)
  }
  payload.login_agreement_documents = documents
  payload.login_agreement_mode = draft.login_agreement_mode === 'checkbox' ? 'checkbox' : 'modal'
  return payload
}
