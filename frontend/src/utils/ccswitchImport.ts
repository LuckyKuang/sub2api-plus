import type { GroupPlatform } from '@/types'
import { buildCodexApiKeyAuthConfig } from '@/utils/codexAuthConfig'

export const OPENAI_CC_SWITCH_CODEX_MODEL = 'gpt-6.1-sol'
export const GROK_CC_SWITCH_MODEL = 'grok-4.5'

export type CcSwitchClientType = 'claude' | 'gemini' | 'codex-http' | 'codex-websocket'

export interface CcSwitchImportConfig {
  app: string
  endpoint: string
  model?: string
}

export interface CcSwitchImportDeeplinkInput {
  baseUrl: string
  platform?: GroupPlatform | null
  clientType: CcSwitchClientType
  providerName: string
  apiKey: string
  usageScript: string
}

/**
 * Normalize an admin-configured endpoint address to its site root origin
 * (no trailing slashes and no trailing `/v1` or `/v1beta` suffix). Clients
 * such as Claude Code and Gemini CLI append their own version prefix, so
 * passing a URL that already ends in `/v1` or `/v1beta` would produce
 * `/v1/v1/messages` or `/v1beta/v1beta/*`.
 */
export function normalizeRootBaseUrl(baseUrl: string): string {
  const fallback = typeof window !== 'undefined' ? window.location.origin : ''
  const raw = (baseUrl || '').trim() || fallback
  const trimmed = raw.replace(/\/+$/, '')
  const root = trimmed.replace(/(\/v1beta|\/v1)+$/i, '').replace(/\/+$/, '')
  return root || trimmed
}

function withV1Endpoint(baseUrl: string): string {
  return `${normalizeRootBaseUrl(baseUrl)}/v1`
}

/**
 * Balance query CC Switch runs against the imported provider. `usageBaseUrl`
 * is passed explicitly in the deeplink as the clean site root, and the script
 * itself also strips trailing `/v1` segments defensively so editing the base
 * URL inside CC Switch never produces `/v1/v1/usage` (HTTP 404).
 */
export const CC_SWITCH_USAGE_SCRIPT = `({
    request: {
      url: "{{baseUrl}}".replace(/\\/+$/, "").replace(/(\\/v1)+$/, "").replace(/\\/+$/, "") + "/v1/usage",
      method: "GET",
      headers: { "Authorization": "Bearer {{apiKey}}" }
    },
    extractor: function(response) {
      const remaining = response?.remaining ?? response?.quota?.remaining ?? response?.balance;
      const unit = response?.unit ?? response?.quota?.unit ?? "USD";
      return {
        isValid: response?.is_active ?? response?.isValid ?? true,
        remaining,
        unit
      };
    }
  })`

export function resolveCcSwitchImportConfig(
  platform: GroupPlatform | undefined | null,
  clientType: CcSwitchClientType,
  baseUrl: string
): CcSwitchImportConfig {
  const root = normalizeRootBaseUrl(baseUrl)
  const v1 = withV1Endpoint(baseUrl)
  switch (platform || 'anthropic') {
    case 'antigravity':
      return {
        app: clientType === 'gemini' ? 'gemini' : 'claude',
        endpoint: `${root}/antigravity`
      }
    case 'openai':
      return {
        app: 'codex',
        // Codex appends `/responses` to base_url; align with UseKeyModal's `/v1` endpoint convention.
        endpoint: v1,
        model: OPENAI_CC_SWITCH_CODEX_MODEL
      }
    case 'composite':
      // Composite serves Messages, Responses and Gemini routes; the selected
      // client decides which CC Switch app and base URL convention it receives.
      if (clientType === 'gemini') {
        return {
          app: 'gemini',
          endpoint: root
        }
      }
      if (clientType === 'codex-http' || clientType === 'codex-websocket') {
        return {
          app: 'codex',
          endpoint: v1,
          model: OPENAI_CC_SWITCH_CODEX_MODEL
        }
      }
      return {
        app: 'claude',
        endpoint: root
      }
    case 'gemini':
      return {
        app: 'gemini',
        endpoint: root
      }
    case 'grok':
      return {
        app: 'grokbuild',
        endpoint: v1,
        model: GROK_CC_SWITCH_MODEL
      }
    default:
      return {
        app: 'claude',
        endpoint: root
      }
  }
}

export function buildCcSwitchImportDeeplink(input: CcSwitchImportDeeplinkInput): string {
  const config = resolveCcSwitchImportConfig(input.platform, input.clientType, input.baseUrl)
  const usageBaseUrl = normalizeRootBaseUrl(input.baseUrl)
  const entries: [string, string][] = [
    ['resource', 'provider'],
    ['app', config.app],
    ['name', input.providerName],
    ['homepage', usageBaseUrl],
    ['endpoint', config.endpoint],
    ['usageBaseUrl', usageBaseUrl],
    ['apiKey', input.apiKey],
    ['configFormat', 'json'],
    ['usageEnabled', 'true'],
    ['usageScript', btoa(input.usageScript)],
    ['usageAutoInterval', '30']
  ]

  if (config.model) {
    entries.splice(2, 0, ['model', config.model])
  }

  if (config.app === 'codex') {
    // CC Switch's embedded-config import preserves provider auth and headers.
    // It deliberately leaves global [features] settings to the user.
    let transport = ''
    if (input.platform === 'composite') {
      transport = 'supports_websockets = false\n'
    } else if (input.clientType === 'codex-http' || input.clientType === 'codex-websocket') {
      transport = `supports_websockets = ${input.clientType === 'codex-websocket'}\n`
    }
    const codexConfig = `model_provider = "sub2api"
model = ${JSON.stringify(config.model)}
web_search = "live"

[model_providers.sub2api]
name = "Sub2API"
base_url = ${JSON.stringify(config.endpoint)}
wire_api = "responses"
${transport}${buildCodexApiKeyAuthConfig(input.apiKey)}
`
    const payload = JSON.stringify({ config: codexConfig })
    const bytes = new TextEncoder().encode(payload)
    entries.push(['config', btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))])
  }

  return `ccswitch://v1/import?${new URLSearchParams(entries).toString()}`
}
