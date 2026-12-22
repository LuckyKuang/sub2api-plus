import { apiClient } from '@/api/client'

export type JsonObject = Record<string, unknown>
export interface Page<T> { items: T[]; total: number; page: number; page_size: number; pages: number }

export interface PluginCapability { id: string; platform: string; account_type: string }
export interface PluginInstallation {
  id: number; plugin_key: string; name: string; version: string; description?: string; author?: string
  manifest: { capabilities: PluginCapability[]; [key: string]: unknown }
  signature_status: 'trusted' | 'unsigned' | string
  state: 'disabled' | 'starting' | 'enabled' | 'error' | 'incompatible'
  last_error?: string; bindings: Array<{ id: number; capability: string; platform: string; account_type: string; enabled: boolean; rollout_percent: number }>
  compatibility: { compatible: boolean; tested: boolean; status: 'compatible' | 'untested' | 'incompatible'; message: string; current_sub2api_version: string; required_sub2api_version: string; recommended_sub2api_version?: string }
  runtime_healthy: boolean; runtime_message?: string
}
export interface PluginUISession { url: string; bridge_token: string; ui_bridge_version: number; expires_at: string }
export interface PluginResult { success: boolean; message: string; latency_ms?: number; status_json?: string }

export const pluginsAPI = {
  list: () => apiClient.get<PluginInstallation[]>('/admin/plugins').then(r => r.data),
  upload: (file: File) => { const form = new FormData(); form.append('plugin', file); return apiClient.post<PluginInstallation>('/admin/plugins/upload', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }).then(r => r.data) },
  enable: (id: number, rollout: number, acceptUntested: boolean) => apiClient.post(`/admin/plugins/${id}/enable`, { rollout_percent: rollout, accept_untested: acceptUntested }),
  disable: (id: number) => apiClient.post(`/admin/plugins/${id}/disable`),
  remove: (id: number) => apiClient.delete(`/admin/plugins/${id}`),
  getConfig: (id: number) => apiClient.get<JsonObject>(`/admin/plugins/${id}/config`).then(r => r.data),
  saveConfig: (id: number, config: JsonObject) => apiClient.put<JsonObject>(`/admin/plugins/${id}/config`, config).then(r => r.data),
  test: (id: number) => apiClient.post<PluginResult>(`/admin/plugins/${id}/test`).then(r => r.data),
  status: (id: number) => apiClient.get<PluginResult>(`/admin/plugins/${id}/status`).then(r => r.data),
  createUISession: (id: number) => apiClient.post<PluginUISession>(`/admin/plugins/${id}/ui-session`).then(r => r.data),
}
export const groupsAPI = {
  all: () => apiClient.get<Array<{ id: number; name: string; subscription_type?: string; status?: string; platform?: string }>>('/admin/groups/all', { params: { include_inactive: true } }).then(r => r.data),
  getAll: () => apiClient.get<Array<{ id: number; name: string; subscription_type?: string; status?: string; platform?: string }>>('/admin/groups/all').then(r => r.data),
}

export interface AnnouncementCondition { type: 'subscription' | 'balance'; operator?: 'gt' | 'gte' | 'lt' | 'lte' | 'eq'; value?: number; group_ids?: number[] }
export interface AnnouncementTargeting { any_of?: Array<{ all_of: AnnouncementCondition[] }> }
export interface Announcement {
  id: number; title: string; content: string; status: 'draft' | 'active' | 'archived'; notify_mode: 'silent' | 'popup'
  starts_at?: string; ends_at?: string; targeting?: AnnouncementTargeting; created_at: string
}
export interface ReadStatus { id?: number; user_id: number; username: string; email: string; balance: number; eligible: boolean; read_at?: string | null }
export const announcementsAPI = {
  list: (page: number, pageSize: number, filters: JsonObject, signal?: AbortSignal) => apiClient.get<Page<Announcement>>('/admin/announcements', { params: { page, page_size: pageSize, ...filters }, signal }).then(r => r.data),
  create: (payload: JsonObject) => apiClient.post<Announcement>('/admin/announcements', payload).then(r => r.data),
  update: (id: number, payload: JsonObject) => apiClient.put<Announcement>(`/admin/announcements/${id}`, payload).then(r => r.data),
  delete: (id: number) => apiClient.delete(`/admin/announcements/${id}`),
  readStatus: (id: number, page: number, pageSize: number, filters: JsonObject, signal?: AbortSignal) => apiClient.get<Page<ReadStatus>>(`/admin/announcements/${id}/read-status`, { params: { page, page_size: pageSize, ...filters }, signal }).then(r => r.data),
}

export interface RiskEndpoint { id: string; name: string; enabled: boolean; priority: number; base_url: string; model: string; proxy_id?: number | null; api_key_configured: boolean; api_key_count: number; api_key_masks?: string[]; api_key_statuses?: Array<JsonObject>; timeout_ms: number; cooldown_seconds: number; failure_threshold: number; manual_paused: boolean; runtime?: { status: string; failure_count: number; last_error: string; half_open: boolean } }
export interface RiskConfig extends JsonObject { enabled: boolean; mode: 'off' | 'observe' | 'pre_block'; text_api_mode: 'auto' | 'blocking' | 'observe' | 'off'; base_url: string; model: string; endpoints: RiskEndpoint[]; timeout_ms: number; sample_rate: number; all_groups: boolean; group_ids: number[]; thresholds: Record<string, number>; blocked_keywords: string[]; keyword_blocking_mode: 'keyword_only' | 'keyword_and_api' | 'api_only'; model_filter: { type: 'all' | 'include' | 'exclude'; models: string[] }; worker_count: number; queue_size: number; block_status: number; block_message: string; email_on_hit: boolean; auto_ban_enabled: boolean; ban_threshold: number; violation_window_hours: number; retry_count: number; hit_retention_days: number; non_hit_retention_days: number; session_block_enabled: boolean; session_block_ttl_seconds: number; [key: string]: unknown }
export interface RiskLog extends JsonObject { id: number; request_id: string; user_email: string; moderation_endpoint_name: string; model: string; mode: string; action: string; highest_category: string; highest_score: number; input_excerpt: string; error: string; auto_banned: boolean; created_at: string }
export const riskAPI = {
  config: () => apiClient.get<RiskConfig>('/admin/risk-control/config').then(r => r.data),
  update: (config: JsonObject) => apiClient.put<RiskConfig>('/admin/risk-control/config', config).then(r => r.data),
  status: () => apiClient.get<JsonObject>('/admin/risk-control/status').then(r => r.data),
  logs: (params: JsonObject) => apiClient.get<Page<RiskLog>>('/admin/risk-control/logs', { params }).then(r => r.data),
  unban: (id: number) => apiClient.post(`/admin/risk-control/users/${id}/unban`),
  pause: (id: string, paused: boolean) => apiClient.post<RiskConfig>(`/admin/risk-control/endpoints/${encodeURIComponent(id)}/${paused ? 'pause' : 'resume'}`).then(r => r.data),
  clearHashes: () => apiClient.delete('/admin/risk-control/hashes/all'),
  clearSessions: () => apiClient.delete('/admin/risk-control/sessions/all'),
  testKeys: (payload: JsonObject) => apiClient.post<{ items: JsonObject[] }>('/admin/risk-control/api-keys/test', payload).then(r => r.data),
}

export interface PromptEndpoint { id: string; name: string; protocol: 'openai_compatible'; base_url: string; model: string; timeout_ms: number; input_limit: number; enabled: boolean; has_token: boolean; token_status: string; token?: string; clear_token?: boolean }
export interface PromptConfig extends JsonObject { enabled: boolean; blocking_enabled: boolean; store_pass_events: boolean; effective_mode: 'off' | 'async_audit' | 'blocking'; strategy: 'priority'; worker_count: number; queue_capacity: number; scanners: string[]; all_groups: boolean; group_ids: number[]; endpoints: PromptEndpoint[]; config_version: number; updated_at: string; change_summary: string }
export interface PromptEvent extends JsonObject { id: number; snapshot: JsonObject & { request_id: string; user_email: string; model: string; redacted_preview: string; full_prompt: string; full_prompt_truncated: boolean }; decision: string; risk_level: string; action: string; categories: string[]; issue_summaries: Array<JsonObject>; latency_ms: number; created_at: string }
export interface PromptFilters { decision: string; risk_level: string; endpoint: string; group_id: string; user_id: string; api_key_id: string; request_id: string; client_ip: string; prompt_hash: string; keyword: string; start_at: string; end_at: string }
export interface PromptPreview { matched_count: number; snapshot_max_id: number; filter_hash: string; confirmation_token: string; expires_at: string }
export const emptyPromptFilters = (): PromptFilters => ({ decision: '', risk_level: '', endpoint: '', group_id: '', user_id: '', api_key_id: '', request_id: '', client_ip: '', prompt_hash: '', keyword: '', start_at: '', end_at: '' })
export function promptQuery(filters: PromptFilters): JsonObject {
  const query: JsonObject = {}
  for (const key of ['decision', 'risk_level', 'endpoint', 'request_id', 'client_ip', 'prompt_hash', 'keyword'] as const) if (filters[key].trim()) query[key] = filters[key].trim()
  for (const key of ['group_id', 'user_id', 'api_key_id'] as const) { const value = Number(filters[key]); if (Number.isInteger(value) && value > 0) query[key] = value }
  for (const key of ['start_at', 'end_at'] as const) { const date = new Date(filters[key]); if (!Number.isNaN(date.getTime())) query[key] = date.toISOString() }
  return query
}
export const promptAPI = {
  config: () => apiClient.get<PromptConfig>('/admin/prompt-audit/config').then(r => r.data),
  update: (payload: JsonObject) => apiClient.put<PromptConfig>('/admin/prompt-audit/config', payload).then(r => r.data),
  probe: (endpoint: PromptEndpoint) => apiClient.post('/admin/prompt-audit/endpoints/probe', { endpoint }).then(r => r.data),
  runtime: () => apiClient.get<JsonObject>('/admin/prompt-audit/runtime').then(r => r.data),
  events: (filters: PromptFilters, page: number, pageSize: number) => apiClient.get<Page<PromptEvent>>('/admin/prompt-audit/events', { params: { page, page_size: pageSize, ...promptQuery(filters) } }).then(r => r.data),
  event: (id: number) => apiClient.get<PromptEvent>(`/admin/prompt-audit/events/${id}`).then(r => r.data),
  delete: (id: number) => apiClient.delete<{ deleted_events: number }>(`/admin/prompt-audit/events/${id}`).then(r => r.data),
  batchDelete: (ids: number[]) => apiClient.post<{ deleted_events: number }>('/admin/prompt-audit/events/batch-delete', { ids }).then(r => r.data),
  previewDelete: (filters: PromptFilters) => apiClient.post<PromptPreview>('/admin/prompt-audit/events/delete-preview', promptQuery(filters)).then(r => r.data),
  deleteByFilter: (filters: PromptFilters, preview: PromptPreview) => apiClient.post<{ deleted_events: number }>('/admin/prompt-audit/events/delete-by-filter', { filter: promptQuery(filters), snapshot_max_id: preview.snapshot_max_id, filter_hash: preview.filter_hash, confirmation_token: preview.confirmation_token, confirm: true }).then(r => r.data),
}

export interface VersionInfo { current_version: string; latest_version: string; has_update: boolean; build_type: string; release_info?: { html_url: string; body: string; published_at: string } }
export const systemAPI = {
  version: () => apiClient.get<{ version: string }>('/admin/system/version').then(r => r.data),
  checkUpdates: (force = false) => apiClient.get<VersionInfo>('/admin/system/check-updates', { params: force ? { force: 'true' } : undefined }).then(r => r.data),
  rollbackVersions: () => apiClient.get<{ versions: Array<{ version: string; published_at: string; html_url: string }> }>('/admin/system/rollback-versions').then(r => r.data),
  update: () => apiClient.post<{ need_restart: boolean }>('/admin/system/update', undefined, { timeout: 900000 }).then(r => r.data),
  rollback: (version: string) => apiClient.post<{ need_restart: boolean }>('/admin/system/rollback', { version }, { timeout: 900000 }).then(r => r.data),
  restart: () => apiClient.post('/admin/system/restart'),
}

export const settingsAPI = {
  get: () => apiClient.get<JsonObject>('/admin/settings').then(r => r.data),
  update: (payload: JsonObject) => apiClient.put<JsonObject>('/admin/settings', payload).then(r => r.data),
  testSmtp: (payload: JsonObject) => apiClient.post('/admin/settings/test-smtp', payload).then(r => r.data),
  sendTestEmail: (payload: JsonObject) => apiClient.post('/admin/settings/send-test-email', payload).then(r => r.data),
}
