import { buildCodexModelCatalogUrl } from '@/api/codex'
import { buildCodexApiKeyAuthConfig } from '@/utils/codexAuthConfig'
import {
  findCodexCatalogModel, formatCodexReasoningEffortTomlLine,
  parseCodexCatalogModels, selectCodexConfigReasoningEffort,
} from '@/utils/codexCatalogConfig'

export type KeyShell = 'unix' | 'cmd' | 'powershell' | 'windows'
export type CodexAuthMode = 'legacy' | 'api-key'
export interface KeyConfigFile { path: string; content: string; hint?: string }
export interface KeyConfigContext {
  platform: string
  client: string
  shell: KeyShell
  baseUrl: string
  apiKey: string
  authMode: CodexAuthMode
  catalogContent: string
  catalogMode: 'remote' | 'file'
}

const rootOf = (baseUrl: string) => (baseUrl || window.location.origin).replace(/\/v1\/?$/, '').replace(/\/+$/, '')
const ensure = (base: string, suffix: string) => `${base.replace(/\/+$/, '')}${suffix}`
const tomlEscape = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
const envBlock = (shell: KeyShell, values: Record<string, string>) => Object.entries(values).map(([name, value]) => {
  if (shell === 'cmd') return `set ${name}=${value}`
  if (shell === 'powershell' || shell === 'windows') return `$env:${name}="${value}"`
  return `export ${name}="${value}"`
}).join('\n')
const shellName = (shell: KeyShell) => shell === 'cmd' ? 'Command Prompt' : shell === 'powershell' || shell === 'windows' ? 'PowerShell' : 'Terminal'
const configDir = (windows: boolean, family: string) => windows ? `%userprofile%\\.${family}` : `~/.${family}`
const joinPath = (dir: string, file: string, windows: boolean) => `${dir}${windows ? '\\' : '/'}${file}`

function catalogModel(context: KeyConfigContext, preferred: string) {
  const models = parseCodexCatalogModels(context.catalogContent)
  return models.some(model => model.slug === preferred) ? preferred : models[0]?.slug || preferred
}
function reasoning(context: KeyConfigContext, slug: string) {
  return formatCodexReasoningEffortTomlLine(selectCodexConfigReasoningEffort(findCodexCatalogModel(context.catalogContent, slug)))
}
function catalogToml(context: KeyConfigContext) {
  return context.catalogMode === 'file' ? 'model_catalog_json = "~/.codex/codex-models.json"\n' : ''
}
function catalogRemote(context: KeyConfigContext, baseUrl: string) {
  return context.catalogMode === 'remote' ? `model_catalog_url = "${tomlEscape(buildCodexModelCatalogUrl(baseUrl))}"\n` : ''
}

function anthropicFiles(context: KeyConfigContext, baseUrl: string, extra: Record<string, string> = {}, hint?: string): KeyConfigFile[] {
  const values = { ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_AUTH_TOKEN: context.apiKey, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ...extra }
  const windows = context.shell === 'cmd' || context.shell === 'powershell'
  return [
    { path: shellName(context.shell), content: envBlock(context.shell, values) },
    { path: windows ? '%USERPROFILE%\\.claude\\settings.json' : '~/.claude/settings.json', content: JSON.stringify({ $schema: 'https://json.schemastore.org/claude-code-settings.json', env: values }, null, 2), hint },
  ]
}

function routedCodex(context: KeyConfigContext, baseUrl: string, platform: string): KeyConfigFile[] {
  const windows = context.shell === 'windows'
  const preferred: Record<string, string> = {
    openai: 'gpt-6.1-sol', anthropic: 'claude-sonnet-4-6', gemini: 'gemini-2.5-pro',
    antigravity: 'claude-sonnet-4-6', grok: 'grok-4.5', kimi: 'kimi-k2.5', zhipu: 'glm-4.7',
    deepseek: 'deepseek-v4-pro', minimax: 'MiniMax-M3', stepfun: '<model-id>',
    opencode_go: 'glm-5.3', composite: 'MODEL', custom: 'MODEL', ollama_cloud: 'gpt-oss:120b',
  }
  const label: Record<string, string> = {
    openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', antigravity: 'Antigravity',
    grok: 'Grok', kimi: 'Kimi', zhipu: 'Zhipu', deepseek: 'DeepSeek', minimax: 'MiniMax',
    stepfun: 'StepFun', opencode_go: 'OpenCode', typesafe: 'TypeSafe / Jev',
    command_code: 'Command Code', cline: 'Cline', composite: 'Composite', custom: 'Custom', ollama_cloud: 'Ollama Cloud',
  }
  const model = catalogModel(context, preferred[platform] || 'MODEL')
  const hintKey = ['deepseek', 'minimax', 'composite'].includes(platform) ? `keys.useKeyModal.${platform}.codexConfigTomlHint` : 'keys.useKeyModal.routedCodex.configTomlHint'
  return [
    { path: shellName(context.shell), content: envBlock(context.shell, { SUB2API_API_KEY: context.apiKey }) },
    {
      path: joinPath(configDir(windows, 'codex'), 'config.toml', windows),
      hint: hintKey,
      content: `# Codex CLI -> Sub2API ${label[platform] || platform} group
model_provider = "sub2api"
model = "${model}"
review_model = "${model}"
${catalogToml(context)}
[model_providers.sub2api]
name = "Sub2API Plus ${label[platform] || platform}"
base_url = "${baseUrl}"
${catalogRemote(context, baseUrl)}env_key = "SUB2API_API_KEY"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false${context.catalogMode === 'remote' ? '\n\n[features]\napi_key_model_discovery = true' : ''}`,
    },
  ]
}

function openaiFiles(context: KeyConfigContext, baseUrl: string, websocket: boolean): KeyConfigFile[] {
  const windows = context.shell === 'windows'
  const model = catalogModel(context, 'gpt-6.1-sol')
  const auth = context.authMode === 'api-key' ? buildCodexApiKeyAuthConfig(context.apiKey) : 'requires_openai_auth = true'
  const config = `model_provider = "OpenAI"
model = "${model}"
review_model = "${model}"
web_search = "live"
${reasoning(context, model)}${catalogToml(context)}
[sandbox_workspace_write]
network_access = true

[model_providers.OpenAI]
name = "OpenAI"
base_url = "${baseUrl}"
${catalogRemote(context, baseUrl)}wire_api = "responses"
supports_websockets = ${websocket}
${auth}

[features]
${context.catalogMode === 'remote' ? 'api_key_model_discovery = true\n' : ''}${context.authMode === 'api-key' ? 'image_generation = true\n' : ''}${websocket ? 'responses_websockets_v2 = true\n' : ''}goals = true`
  const files: KeyConfigFile[] = [{ path: joinPath(configDir(windows, 'codex'), 'config.toml', windows), content: config, hint: 'keys.useKeyModal.openai.configTomlHint' }]
  if (context.authMode === 'legacy') files.push({ path: joinPath(configDir(windows, 'codex'), 'auth.json', windows), content: JSON.stringify({ OPENAI_API_KEY: context.apiKey }, null, 2) })
  return files
}

function grokCodex(context: KeyConfigContext, baseUrl: string): KeyConfigFile[] {
  const windows = context.shell === 'windows'
  const model = catalogModel(context, 'grok-4.5')
  return [
    { path: shellName(context.shell), content: envBlock(context.shell, { SUB2API_API_KEY: context.apiKey }) },
    {
      path: joinPath(configDir(windows, 'codex'), 'config.toml', windows),
      hint: 'keys.useKeyModal.grok.codexConfigTomlHint',
      content: `# Codex CLI → Sub2API Plus Grok group
# Text models only. Image/video use Imagine model IDs on media endpoints.
model_provider = "sub2api"
model = "${model}"
${catalogToml(context)}# Optional:
# review_model = "${model}"
# model_reasoning_effort = "medium"
# model_context_window = 500000

[model_providers.sub2api]
name = "Sub2API Plus Grok"
base_url = "${baseUrl}"
${catalogRemote(context, baseUrl)}# Prefer env_key (variable NAME). Do not combine with experimental_bearer_token.
env_key = "SUB2API_API_KEY"
# Fallback only if you cannot set env (discouraged — keeps secret on disk):
# experimental_bearer_token = "${context.apiKey}"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false

${context.catalogMode === 'remote' ? '[features]\napi_key_model_discovery = true\n\n# Optional:' : '# Optional:\n# [features]'}
# goals = true`,
    },
  ]
}

function grokCli(context: KeyConfigContext, baseUrl: string): KeyConfigFile[] {
  const windows = ['windows', 'cmd', 'powershell'].includes(context.shell)
  const config = `# Grok Build CLI → Sub2API Grok group (API key auth).
# Docs: ~/.grok/docs/user-guide/05-configuration.md + 11-custom-models.md
# Verify after save: grok inspect
#
# IMPORTANT: api_backend must be "responses" for Sub2API Grok (POST /v1/responses).
# If omitted, Grok Build defaults to chat_completions (/v1/chat/completions).
# Keep api_backend = "responses" on every model entry.
#
# Prefer env_key over hardcoding api_key (never commit secrets).
# Also export GROK_MODELS_BASE_URL + XAI_API_KEY in the shell block above.

# Global inference / catalog endpoints (same role as env GROK_MODELS_BASE_URL).
# When models_base_url is set, Grok uses API-key Bearer auth (no grok login required).
[endpoints]
models_base_url = "${baseUrl}"              # inference base; model list defaults to {base}/models
models_list_url = "${baseUrl}/models"       # optional override (env: GROK_MODELS_LIST_URL)
xai_api_base_url = "${baseUrl}"             # public xAI API base override for gateway routing
cli_chat_proxy_base_url = "${baseUrl}"      # CLI chat-proxy base (env: GROK_CLI_CHAT_PROXY_BASE_URL)

# Prefer API key when using a custom gateway (matches Sub2API).
# Requires XAI_API_KEY env or per-model env_key / api_key.
[auth]
preferred_method = "api_key"

[model."grok-4.5"]
model = "grok-4.5"                          # id sent to the API
name = "Grok 4.5"                           # shown in /model picker
description = "Grok 4.5 via Sub2API Plus (Responses)"
# base_url inherits from [endpoints].models_base_url; override only if needed:
# base_url = "${baseUrl}"
env_key = "XAI_API_KEY"                     # or: api_key = "${context.apiKey}" (not recommended)
api_backend = "responses"                   # chat_completions | responses | messages
context_window = 500000                     # drives auto-compaction timing
# Optional sampling (global defaults can live under [models] instead):
# temperature = 0.7
# top_p = 0.95
# max_completion_tokens = 8192
# Server-side (backend) web_search tools — only if your gateway exposes them:
supports_backend_search = true

[model."grok-build-0.1"]
model = "grok-build-0.1"
name = "Grok Build"
description = "Coding / agent sessions (xAI recommends grok-build* for coding)"
env_key = "XAI_API_KEY"
api_backend = "responses"
context_window = 256000
supports_backend_search = true

# Text multi-agent / client web_search sub-agent (NOT Imagine image/video).
[model."grok-4.20-multi-agent-0309"]
model = "grok-4.20-multi-agent-0309"
name = "Grok 4.20 Multi Agent (text / web_search)"
description = "Text multi-agent; use for web_search sub-agent, not image/video"
env_key = "XAI_API_KEY"
api_backend = "responses"
context_window = 1000000
supports_backend_search = true

[model."grok-4.3"]
model = "grok-4.3"
name = "Grok 4.3"
env_key = "XAI_API_KEY"
api_backend = "responses"
context_window = 1000000
supports_backend_search = true

[models]
# xAI recommends grok-build* for coding/agent sessions; use grok-4.5 for general chat.
default = "grok-4.5"
web_search = "grok-4.5"                     # client-side web_search tool model
image_description = "grok-4.5"              # vision/describe-image helper model
# Optional environment-wide sampling defaults (per-model values win):
# temperature = 0.7
# top_p = 0.95
# max_completion_tokens = 8192
# max_retries = 8

[session]
auto_compact_threshold_percent = 80         # auto-compact at this % of context_window

# Imagine tools: model IDs go to Sub2API media endpoints (not the text [model.*] catalog).
# Enable only if the Grok group allows image/video generation.
[features]
image_gen = true
video_gen = true
image_gen_model_override = "grok-imagine-image-2.0"   # or grok-imagine-image
image_edit_model_override = "grok-imagine-image-2.0"
# telemetry = false
# remote_fetch = true                         # set false for air-gapped / pure-gateway catalogs
# lsp_tools = false`
  return [
    { path: shellName(context.shell), content: envBlock(context.shell, { GROK_MODELS_BASE_URL: baseUrl, XAI_API_KEY: context.apiKey }) },
    { path: joinPath(configDir(windows, 'grok'), 'config.toml', windows), content: config, hint: 'keys.useKeyModal.grok.configTomlHint' },
  ]
}

const variants = (...names: string[]) => Object.fromEntries(names.map(name => [name, {}]))
const effortVariants = () => Object.fromEntries(['low', 'medium', 'high', 'xhigh', 'max'].map(name => [name, { effort: name }]))
const openaiModel = (name: string, context: number, output = 128000, extra: object = {}) => ({ name, limit: { context, output }, options: { store: false }, variants: variants('low', 'medium', 'high', 'xhigh', 'max'), ...extra })
const geminiModel = (name: string, output: string[] = ['text'], thinking = true) => ({ name, limit: { context: 1048576, output: 65536 }, modalities: { input: output.includes('image') ? ['text', 'image'] : ['text', 'image', 'pdf'], output }, ...(thinking ? { options: { thinking: { budgetTokens: 24576, type: 'enabled' } } } : {}) })

function openCode(context: KeyConfigContext, baseUrl: string, platform: string, pathLabel?: string): KeyConfigFile {
  const openaiModels = {
    'gpt-6-astra': openaiModel('GPT-6 Astra', 872000),
    'gpt-5.2': openaiModel('GPT-5.2', 400000, 128000, { variants: variants('low', 'medium', 'high', 'xhigh') }),
    'gpt-5.6': openaiModel('GPT-5.6 (Sol)', 1050000),
    'gpt-6.3-astra': openaiModel('GPT-6.3 Astra', 1050000),
    'gpt-6.2-sol': openaiModel('GPT-6.2 Sol', 1050000),
    'gpt-6.2-astra': openaiModel('GPT-6.2 Astra', 1050000),
    'gpt-6.1-sol': openaiModel('GPT-6.1 Sol', 1050000),
    'gpt-6.1-terra': openaiModel('GPT-6.1 Terra', 500000, 128000, { limit: { context: 500000 } }),
    'gpt-6-sol': openaiModel('GPT-6 Sol', 1050000, 128000, { variants: variants('none', 'low', 'medium', 'high', 'xhigh', 'max') }),
    'gpt-6-luna': openaiModel('GPT-6 Luna', 1050000),
    'gpt-5.6-sol': openaiModel('GPT-5.6 Sol', 1050000),
    'gpt-5.6-terra': openaiModel('GPT-5.6 Terra', 1050000),
    'gpt-5.6-luna': openaiModel('GPT-5.6 Luna', 1050000),
    'gpt-5.5': openaiModel('GPT-5.5', 1050000, 128000, { variants: variants('low', 'medium', 'high', 'xhigh') }),
    'gpt-5.4': openaiModel('GPT-5.4', 1050000, 128000, { variants: variants('low', 'medium', 'high', 'xhigh') }),
    'gpt-5.4-mini': openaiModel('GPT-5.4 Mini', 400000, 128000, { variants: variants('low', 'medium', 'high', 'xhigh') }),
    'gpt-5.3-codex-spark': openaiModel('GPT-5.3 Codex Spark', 128000, 32000, { variants: variants('low', 'medium', 'high', 'xhigh') }),
    'codex-mini-latest': openaiModel('Codex Mini', 200000, 100000, { variants: variants('low', 'medium', 'high') }),
  }
  const geminiModels = Object.fromEntries([
    'gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.5-flash',
    'gemini-3-flash-preview', 'gemini-3-pro-preview', 'gemini-3.1-pro-preview',
    'gemini-3-pro-image', 'gemini-3.1-flash-image', 'gemini-3.1-pro-image',
  ].map(id => [id, geminiModel(id.replace(/^gemini/, 'Gemini '), id.includes('image') ? ['image'] : ['text'])]))
  const antigravityModels = Object.fromEntries([
    'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash-thinking',
    'gemini-3-flash', 'gemini-3.1-pro-low', 'gemini-3.1-pro-high',
    'gemini-2.5-flash-image', 'gemini-3.1-flash-image',
  ].map(id => [id, geminiModel(id.replace(/^gemini/, 'Gemini '), id.includes('image') ? ['image'] : ['text'])]))
  const claudeModel = (_id: string, name: string, context: number, output: number, effort = 'high') => ({
    name, limit: { context, output }, modalities: { input: ['text', 'image', 'pdf'], output: ['text'] },
    options: { thinking: { type: 'adaptive' }, effort }, variants: effortVariants(),
  })
  const claudeModels = {
    'claude-fable-5-1': { name: 'Claude Fable 5.1', limit: { context: 1048576, output: 128000 }, modalities: { input: ['text', 'image', 'pdf'], output: ['text'] }, options: { thinking: { type: 'adaptive' } } },
    'claude-fable-5': { name: 'Claude Fable 5', limit: { context: 1048576, output: 128000 }, modalities: { input: ['text', 'image', 'pdf'], output: ['text'] }, options: { thinking: { type: 'adaptive' } } },
    'claude-opus-4-6-thinking': { name: 'Claude 4.6 Opus (Thinking)', limit: { context: 200000, output: 128000 }, modalities: { input: ['text', 'image', 'pdf'], output: ['text'] }, options: { thinking: { budgetTokens: 24576, type: 'enabled' } } },
    'claude-sonnet-4-6': { name: 'Claude 4.6 Sonnet', limit: { context: 200000, output: 64000 }, modalities: { input: ['text', 'image', 'pdf'], output: ['text'] }, options: { thinking: { budgetTokens: 24576, type: 'enabled' } } },
  }
  const anthropicModels = {
    'claude-fable-5-2': claudeModel('', 'Claude Fable 5.2', 1000000, 128000),
    'claude-mythos-5-2': claudeModel('', 'Claude Mythos 5.2', 1000000, 128000),
    'claude-opus-5-5': claudeModel('', 'Claude Opus 5.5', 1000000, 128000, 'medium'),
    'claude-sonnet-5-5': claudeModel('', 'Claude Sonnet 5.5', 1000000, 128000),
  }
  const grokModels = Object.fromEntries([
    ['grok-4.5', 500000], ['grok-build-0.1', 256000], ['grok-4.20-multi-agent-0309', 1000000],
    ['grok-4.3', 1000000], ['grok-composer-2.5-fast', 500000],
  ].map(([id, limit]) => [id, { name: String(id), limit: { context: limit, output: 64000 } }]))
  const provider: Record<string, { options: { baseURL: string; apiKey: string }, npm?: string, name?: string, models?: object }> = { [platform]: { options: { baseURL: baseUrl, apiKey: context.apiKey } } }
  if (platform === 'gemini') { provider[platform].npm = '@ai-sdk/google'; provider[platform].models = geminiModels }
  else if (platform === 'anthropic') { provider[platform].npm = '@ai-sdk/anthropic'; provider[platform].models = anthropicModels }
  else if (platform === 'antigravity-claude') { provider[platform].npm = '@ai-sdk/anthropic'; provider[platform].name = 'Antigravity (Claude)'; provider[platform].models = claudeModels }
  else if (platform === 'antigravity-gemini') { provider[platform].npm = '@ai-sdk/google'; provider[platform].name = 'Antigravity (Gemini)'; provider[platform].models = antigravityModels }
  else if (platform === 'openai') provider[platform].models = openaiModels
  else if (platform === 'grok') { provider[platform].npm = '@ai-sdk/openai-compatible'; provider[platform].name = 'Grok via Sub2API Plus'; provider[platform].models = grokModels }
  const agent = platform === 'openai' ? { build: { options: { store: false } }, plan: { options: { store: false } } } : undefined
  return { path: pathLabel || 'opencode.json', hint: 'keys.useKeyModal.opencode.hint', content: JSON.stringify({ provider, ...(agent ? { agent } : {}), $schema: 'https://opencode.ai/config.json' }, null, 2) }
}

function geminiFiles(context: KeyConfigContext, baseUrl: string): KeyConfigFile[] {
  const values = { GOOGLE_GEMINI_BASE_URL: baseUrl, GEMINI_API_KEY: context.apiKey, GEMINI_MODEL: 'gemini-2.0-flash' }
  const content = envBlock(context.shell, values) + (context.shell === 'unix' || context.shell === 'powershell' ? '  # ' + 'keys.useKeyModal.gemini.modelComment' : '')
  return [{ path: shellName(context.shell), content }]
}

function systemOne(context: KeyConfigContext, baseUrl: string): KeyConfigFile[] {
  const endpoint = `${baseUrl}/v1/systemone`
  const payload = `{
  "model": "jev-latest",
  "state": "Text to evaluate",
  "questions": {
    "safety": {
      "type": "noul",
      "instructions": "Evaluate whether the text is unsafe"
    }
  }
}`
  if (context.shell === 'powershell') return [{ path: 'PowerShell', content: `$headers = @{ Authorization = "Bearer ${context.apiKey}" }\n$body = @'\n${payload}\n'@\nInvoke-RestMethod -Method Post -Uri "${endpoint}" -Headers $headers -ContentType "application/json" -Body $body` }]
  if (context.shell === 'cmd') return [{ path: 'Command Prompt', content: `curl -X POST "${endpoint}" ^\n  -H "Authorization: Bearer ${context.apiKey}" ^\n  -H "Content-Type: application/json" ^\n  --data "${payload.replace(/\n\s*/g, '').replace(/"/g, '\\"')}"` }]
  return [{ path: 'Terminal', content: `curl -X POST "${endpoint}" \\\n  -H "Authorization: Bearer ${context.apiKey}" \\\n  -H "Content-Type: application/json" \\\n  --data '${payload}'` }]
}

export function buildKeyConfigFiles(context: KeyConfigContext): KeyConfigFile[] {
  const root = rootOf(context.baseUrl)
  const v1 = ensure(root, '/v1')
  if (context.client === 'opencode') {
    switch (context.platform) {
      case 'anthropic': return [openCode(context, v1, 'anthropic')]
      case 'openai': return [openCode(context, v1, 'openai')]
      case 'gemini': return [openCode(context, ensure(root, '/v1beta'), 'gemini')]
      case 'antigravity': return [openCode(context, ensure(root, '/antigravity/v1'), 'antigravity-claude', 'opencode.json (Claude)'), openCode(context, ensure(root, '/antigravity/v1beta'), 'antigravity-gemini', 'opencode.json (Gemini)')]
      case 'grok': return [openCode(context, v1, 'grok')]
      default: return [openCode(context, v1, 'openai')]
    }
  }
  switch (context.platform) {
    case 'typesafe': return systemOne(context, root)
    case 'openai':
      if (context.client === 'claude') return anthropicFiles(context, context.baseUrl, {}, 'keys.useKeyModal.claudeSettingsHint')
      return openaiFiles(context, v1, context.client === 'codex-ws')
    case 'gemini': return context.client === 'codex' ? routedCodex(context, v1, 'gemini') : geminiFiles(context, context.baseUrl)
    case 'antigravity':
      if (context.client === 'codex') return routedCodex(context, v1, 'antigravity')
      if (context.client === 'gemini') return geminiFiles(context, `${context.baseUrl}/antigravity`)
      return anthropicFiles(context, `${context.baseUrl}/antigravity`, {}, 'keys.useKeyModal.claudeSettingsHint')
    case 'grok':
      if (context.client === 'claude') return anthropicFiles(context, root, Object.fromEntries(['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_DEFAULT_FABLE_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL'].map(name => [name, 'grok-4.5'])), 'keys.useKeyModal.claudeSettingsHint')
      if (context.client === 'codex') return grokCodex(context, v1)
      return grokCli(context, v1)
    case 'deepseek': return context.client === 'codex' ? routedCodex(context, v1, 'deepseek') : anthropicFiles(context, root, {}, 'keys.useKeyModal.claudeSettingsHint')
    case 'minimax': return context.client === 'codex' ? routedCodex(context, v1, 'minimax') : anthropicFiles(context, root, {}, 'keys.useKeyModal.claudeSettingsHint')
    default: return context.client === 'codex' && context.platform ? routedCodex(context, v1, context.platform) : anthropicFiles(context, context.baseUrl, {}, 'keys.useKeyModal.claudeSettingsHint')
  }
}

export function keyClientTabs(platform: string | null, claudeCodeOnly = false, allowMessagesDispatch = false) {
  if (!platform) return []
  if (claudeCodeOnly) return ['claude']
  switch (platform) {
    case 'openai': return ['codex', 'codex-ws', ...(allowMessagesDispatch ? ['claude'] : []), 'opencode']
    case 'gemini': return ['gemini', 'codex', 'opencode']
    case 'antigravity': return ['claude', 'gemini', 'codex', 'opencode']
    case 'grok': return ['grok', 'claude', 'codex', 'opencode']
    case 'typesafe': return ['systemone']
    default: return ['claude', 'codex', 'opencode']
  }
}
