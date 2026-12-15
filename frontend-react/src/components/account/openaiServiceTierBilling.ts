export const OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY =
  'openai_ignore_default_service_tier_downgrade' as const

// Keep aligned with officialCodexResponsesHost in the outbound policy.
const OFFICIAL_OPENAI_HOSTS = new Set([
  'chatgpt.com', 'chat.openai.com', 'chatgpt-staging.com', 'api.openai.com',
  'api.openai.org', 'api.openai-staging.com', 'gov.api.openai.com',
  'us.api.openai.com', 'eu.api.openai.com', 'au.api.openai.com', 'ca.api.openai.com',
  'jp.api.openai.com', 'in.api.openai.com', 'sg.api.openai.com', 'kr.api.openai.com',
  'gb.api.openai.com', 'ae.api.openai.com', 'mtls.api.openai.com',
  'mtls-us.api.openai.com', 'mtls-eu.api.openai.com'
])

/**
 * Reports whether an OpenAI API-key base URL is a valid HTTP(S) URL whose host
 * is outside the official Codex Responses host set. Empty or unparseable
 * values return false.
 */
export function isCustomOpenAIBaseUrl(raw: string | null | undefined): boolean {
  const value = (raw ?? '').trim()
  if (!value) return false
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return false
    }
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    return !!host && !OFFICIAL_OPENAI_HOSTS.has(host) &&
      !host.endsWith('.chatgpt.com') && !host.endsWith('.chatgpt-staging.com')
  } catch {
    return false
  }
}
