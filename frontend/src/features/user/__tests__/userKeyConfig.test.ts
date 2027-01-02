import { describe, expect, it } from 'vitest'
import { buildKeyConfigFiles, keyClientTabs, type KeyConfigContext } from '../components/userKeyConfig'

// Requirement: generated client configurations must use the selected
// platform/client endpoint, the selected shell's env syntax and config path,
// and the selected catalog source (remote URL vs local file). API keys stay in
// credential headers/env keys rather than being omitted from the configuration.
const catalog = JSON.stringify({
  models: [
    {
      slug: 'gpt-6.1-sol',
      default_reasoning_level: 'high',
      supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }],
    },
    {
      slug: 'other-model',
      default_reasoning_level: 'none',
      supported_reasoning_levels: [{ effort: 'none' }, { effort: 'medium' }],
    },
  ],
})

const base: KeyConfigContext = {
  platform: 'openai',
  client: 'codex',
  shell: 'unix',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test',
  authMode: 'api-key',
  catalogContent: catalog,
  catalogMode: 'remote',
}

const build = (overrides: Partial<KeyConfigContext> = {}) => buildKeyConfigFiles({ ...base, ...overrides })
const file = (files: ReturnType<typeof build>, path: string) => files.find(item => item.path === path)

describe('buildKeyConfigFiles OpenAI Codex configuration', () => {
  it('writes API-key auth without an auth.json secret and exposes reasoning and remote catalog discovery', () => {
    const files = build()
    expect(files.map(item => item.path)).toEqual(['~/.codex/config.toml'])
    const config = file(files, '~/.codex/config.toml')!
    expect(config.hint).toBe('keys.useKeyModal.openai.configTomlHint')
    expect(config.content).toContain('model = "gpt-6.1-sol"')
    expect(config.content).toContain('review_model = "gpt-6.1-sol"')
    expect(config.content).toContain('model_reasoning_effort = "high"')
    expect(config.content).toContain('requires_openai_auth = false')
    expect(config.content).toContain('experimental_bearer_token = "sk-test"')
    expect(config.content).toContain('"x-openai-actor-authorization" = "local-image-extension"')
    expect(config.content).toContain('base_url = "https://api.example.com/v1"')
    expect(config.content).toContain('model_catalog_url = "https://api.example.com/v1/models"')
    expect(config.content).toContain('api_key_model_discovery = true')
    expect(config.content).toContain('image_generation = true')
    expect(config.content).toContain('supports_websockets = false')
    expect(config.content).not.toContain('responses_websockets_v2')
  })

  it('keeps legacy auth.json separate and enables websocket flags for the codex-ws client', () => {
    const legacy = build({ authMode: 'legacy' })
    expect(legacy.map(item => item.path)).toEqual(['~/.codex/config.toml', '~/.codex/auth.json'])
    expect(file(legacy, '~/.codex/config.toml')!.content).toContain('requires_openai_auth = true')
    expect(file(legacy, '~/.codex/config.toml')!.content).not.toContain('experimental_bearer_token')
    expect(JSON.parse(file(legacy, '~/.codex/auth.json')!.content)).toEqual({ OPENAI_API_KEY: 'sk-test' })

    const websocket = build({ client: 'codex-ws', authMode: 'legacy' })
    expect(file(websocket, '~/.codex/config.toml')!.content).toContain('supports_websockets = true')
    expect(file(websocket, '~/.codex/config.toml')!.content).toContain('responses_websockets_v2 = true')
  })

  it('switches between file catalog mode and remote catalog mode', () => {
    const fileMode = build({ catalogMode: 'file' })
    const config = file(fileMode, '~/.codex/config.toml')!.content
    expect(config).toContain('model_catalog_json = "~/.codex/codex-models.json"')
    expect(config).not.toContain('model_catalog_url')
    expect(config).not.toContain('api_key_model_discovery')

    const remoteMode = build({ catalogMode: 'remote' })
    expect(file(remoteMode, '~/.codex/config.toml')!.content).not.toContain('model_catalog_json')
  })

  it('falls back to the first catalog model and omits reasoning when the default is none or absent', () => {
    const other = build({ catalogContent: JSON.stringify({ models: [{ slug: 'other-model', default_reasoning_level: 'none', supported_reasoning_levels: [{ effort: 'none' }, { effort: 'medium' }] }] }) })
    const otherConfig = file(other, '~/.codex/config.toml')!.content
    expect(otherConfig).toContain('model = "other-model"')
    expect(otherConfig).not.toContain('model_reasoning_effort')

    const noCatalog = build({ catalogContent: '' })
    const fallback = file(noCatalog, '~/.codex/config.toml')!.content
    expect(fallback).toContain('model = "gpt-6.1-sol"')
    expect(fallback).not.toContain('model_reasoning_effort')
  })

  it('uses Windows separators for the Codex config path when the shell is windows', () => {
    const files = build({ shell: 'windows' })
    expect(files.map(item => item.path)).toEqual(['%userprofile%\\.codex\\config.toml'])
    expect(file(files, '%userprofile%\\.codex\\config.toml')!.content).toContain('requires_openai_auth = false')
  })
})

describe('buildKeyConfigFiles Claude and Gemini configuration', () => {
  it.each([
    ['unix', 'Terminal', '~/.claude/settings.json', 'export ANTHROPIC_BASE_URL='],
    ['powershell', 'PowerShell', '%USERPROFILE%\\.claude\\settings.json', '$env:ANTHROPIC_BASE_URL="'],
    ['cmd', 'Command Prompt', '%USERPROFILE%\\.claude\\settings.json', 'set ANTHROPIC_BASE_URL='],
  ] as const)('renders the %s Claude environment and settings file', (shell, shellPath, settingsPath, envPrefix) => {
    const files = build({ platform: 'openai', client: 'claude', shell, baseUrl: 'https://api.example.com/v1' })
    expect(files.map(item => item.path)).toEqual([shellPath, settingsPath])
    expect(file(files, shellPath)!.content).toContain(envPrefix)
    expect(file(files, shellPath)!.content).toContain('ANTHROPIC_AUTH_TOKEN=')
    expect(file(files, shellPath)!.content).toContain('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC')
    const settings = JSON.parse(file(files, settingsPath)!.content)
    expect(settings.env).toMatchObject({
      ANTHROPIC_BASE_URL: 'https://api.example.com/v1',
      ANTHROPIC_AUTH_TOKEN: 'sk-test',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    })
    expect(file(files, settingsPath)!.hint).toBe('keys.useKeyModal.claudeSettingsHint')
  })

  it.each([
    ['unix', 'Terminal', 'export GOOGLE_GEMINI_BASE_URL="https://api.example.com/v1"', 'export GEMINI_API_KEY="sk-test"', true],
    ['powershell', 'PowerShell', '$env:GOOGLE_GEMINI_BASE_URL="https://api.example.com/v1"', '$env:GEMINI_API_KEY="sk-test"', true],
    ['cmd', 'Command Prompt', 'set GOOGLE_GEMINI_BASE_URL=https://api.example.com/v1', 'set GEMINI_API_KEY=sk-test', false],
  ] as const)('renders the %s Gemini shell file and model comment only where supported', (shell, shellPath, baseLine, keyLine, hasComment) => {
    const files = build({ platform: 'gemini', client: 'gemini', shell, baseUrl: 'https://api.example.com/v1' })
    expect(files.map(item => item.path)).toEqual([shellPath])
    const content = file(files, shellPath)!.content
    expect(content).toContain(baseLine)
    expect(content).toContain(keyLine)
    expect(content).toContain('gemini-2.0-flash')
    if (hasComment) expect(content).toContain('keys.useKeyModal.gemini.modelComment')
    else expect(content).not.toContain('keys.useKeyModal.gemini.modelComment')
  })

  it('routes Gemini and Antigravity Codex clients through routed configs and keeps antigravity Claude paths distinct', () => {
    const geminiCodex = build({ platform: 'gemini', client: 'codex', catalogContent: '' })
    expect(file(geminiCodex, '~/.codex/config.toml')!.hint).toBe('keys.useKeyModal.routedCodex.configTomlHint')
    expect(file(geminiCodex, '~/.codex/config.toml')!.content).toContain('model = "gemini-2.5-pro"')
    expect(file(geminiCodex, '~/.codex/config.toml')!.content).toContain('name = "Sub2API Plus Gemini"')

    const antigravityCodex = build({ platform: 'antigravity', client: 'codex', catalogContent: '' })
    expect(file(antigravityCodex, '~/.codex/config.toml')!.content).toContain('model = "claude-sonnet-4-6"')
    expect(file(antigravityCodex, '~/.codex/config.toml')!.content).toContain('Sub2API Plus Antigravity')

    const antigravityGemini = build({ platform: 'antigravity', client: 'gemini', shell: 'powershell' })
    expect(file(antigravityGemini, 'PowerShell')!.content).toContain('https://api.example.com/v1/antigravity')

    const antigravityClaude = build({ platform: 'antigravity', client: 'claude' })
    const settings = JSON.parse(file(antigravityClaude, '~/.claude/settings.json')!.content)
    expect(settings.env.ANTHROPIC_BASE_URL).toBe('https://api.example.com/v1/antigravity')
  })
})

describe('buildKeyConfigFiles Grok and remaining platform mappings', () => {
  it('writes Grok Claude model overrides and strips the v1 suffix from the SDK base', () => {
    const files = build({ platform: 'grok', client: 'claude' })
    const shell = file(files, 'Terminal')!.content
    expect(shell).toContain('ANTHROPIC_BASE_URL="https://api.example.com"')
    for (const name of [
      'ANTHROPIC_MODEL',
      'ANTHROPIC_DEFAULT_OPUS_MODEL',
      'ANTHROPIC_DEFAULT_SONNET_MODEL',
      'ANTHROPIC_DEFAULT_HAIKU_MODEL',
      'ANTHROPIC_DEFAULT_FABLE_MODEL',
      'CLAUDE_CODE_SUBAGENT_MODEL',
    ]) {
      expect(shell).toContain(`${name}="grok-4.5"`)
    }
  })

  it('writes Grok Codex and Grok CLI configs for their respective clients', () => {
    const codex = build({ platform: 'grok', client: 'codex', catalogContent: '' })
    const codexConfig = file(codex, '~/.codex/config.toml')!
    expect(codexConfig.hint).toBe('keys.useKeyModal.grok.codexConfigTomlHint')
    expect(codexConfig.content).toContain('# Codex CLI → Sub2API Plus Grok group')
    expect(codexConfig.content).toContain('model = "grok-4.5"')
    expect(codexConfig.content).toContain('api_key_model_discovery = true')
    expect(codexConfig.content).toContain('[features]')

    const cli = build({ platform: 'grok', client: 'grok', shell: 'windows' })
    expect(cli.map(item => item.path)).toEqual(['PowerShell', '%userprofile%\\.grok\\config.toml'])
    expect(file(cli, 'PowerShell')!.content).toContain('$env:GROK_MODELS_BASE_URL="https://api.example.com/v1"')
    expect(file(cli, 'PowerShell')!.content).toContain('$env:XAI_API_KEY="sk-test"')
    const toml = file(cli, '%userprofile%\\.grok\\config.toml')!
    expect(toml.hint).toBe('keys.useKeyModal.grok.configTomlHint')
    expect(toml.content).toContain('models_base_url = "https://api.example.com/v1"')
    expect(toml.content).toContain('api_backend = "responses"')
  })

  it('routes DeepSeek and MiniMax Codex through hinted configs and other clients through Claude configs', () => {
    const deepseek = build({ platform: 'deepseek', client: 'codex', catalogContent: '' })
    const deepseekConfig = file(deepseek, '~/.codex/config.toml')!
    expect(deepseekConfig.hint).toBe('keys.useKeyModal.deepseek.codexConfigTomlHint')
    expect(deepseekConfig.content).toContain('model = "deepseek-v4-pro"')
    expect(deepseekConfig.content).toContain('Sub2API Plus DeepSeek')
    expect(deepseekConfig.content).toContain('[features]')
    expect(deepseekConfig.content).toContain('api_key_model_discovery = true')

    const minimax = build({ platform: 'minimax', client: 'codex', catalogContent: '' })
    expect(file(minimax, '~/.codex/config.toml')!.hint).toBe('keys.useKeyModal.minimax.codexConfigTomlHint')
    expect(file(minimax, '~/.codex/config.toml')!.content).toContain('model = "MiniMax-M3"')

    const minimaxClaude = build({ platform: 'minimax', client: 'claude' })
    expect(file(minimaxClaude, '~/.claude/settings.json')!.hint).toBe('keys.useKeyModal.claudeSettingsHint')
  })

  it('uses the generic routed path for custom platforms and keeps the configured base for generic Claude files', () => {
    const routed = build({ platform: 'custom', client: 'codex', catalogContent: '' })
    expect(file(routed, '~/.codex/config.toml')!.hint).toBe('keys.useKeyModal.routedCodex.configTomlHint')
    expect(file(routed, '~/.codex/config.toml')!.content).toContain('model = "MODEL"')
    expect(file(routed, '~/.codex/config.toml')!.content).toContain('Sub2API Plus Custom')

    const generic = build({ platform: 'unknown-platform', client: 'claude', authMode: 'api-key' })
    expect(file(generic, '~/.claude/settings.json')!.content).toContain('"ANTHROPIC_BASE_URL": "https://api.example.com/v1"')
  })
})

describe('buildKeyConfigFiles OpenCode, TypeSafe and shell variants', () => {
  const openCodeConfig = (files: ReturnType<typeof build>) => JSON.parse(file(files, 'opencode.json')!.content)

  it.each([
    ['anthropic', '@ai-sdk/anthropic', false],
    ['gemini', '@ai-sdk/google', false],
    ['grok', '@ai-sdk/openai-compatible', false],
    ['openai', undefined, true],
    ['unknown', undefined, true],
  ] as const)('writes the %s OpenCode provider metadata', (platform, npm, hasAgent) => {
    const files = build({ platform, client: 'opencode' })
    const parsed = openCodeConfig(files)
    const key = platform === 'unknown' ? 'openai' : platform
    expect(parsed.provider[key].options.apiKey).toBe('sk-test')
    expect(parsed.provider[key].npm).toBe(npm)
    if (platform === 'openai') {
      expect(parsed.provider.openai.models['gpt-6.1-sol']).toMatchObject({ name: 'GPT-6.1 Sol', limit: { context: 1050000 } })
      expect(parsed.agent).toEqual({ build: { options: { store: false } }, plan: { options: { store: false } } })
    }
    if (platform === 'gemini') expect(parsed.provider.gemini.options.baseURL).toBe('https://api.example.com/v1beta')
    if (platform === 'grok') expect(parsed.provider.grok.name).toBe('Grok via Sub2API Plus')
    if (!hasAgent) expect(parsed.agent).toBeUndefined()
  })

  it('writes two OpenCode files for Antigravity Claude and Gemini providers', () => {
    const files = build({ platform: 'antigravity', client: 'opencode' })
    expect(files.map(item => item.path)).toEqual(['opencode.json (Claude)', 'opencode.json (Gemini)'])
    const claude = JSON.parse(files[0].content)
    const gemini = JSON.parse(files[1].content)
    expect(claude.provider['antigravity-claude']).toMatchObject({ npm: '@ai-sdk/anthropic', name: 'Antigravity (Claude)' })
    expect(claude.provider['antigravity-claude'].options.baseURL).toBe('https://api.example.com/antigravity/v1')
    expect(gemini.provider['antigravity-gemini']).toMatchObject({ npm: '@ai-sdk/google', name: 'Antigravity (Gemini)' })
    expect(gemini.provider['antigravity-gemini'].options.baseURL).toBe('https://api.example.com/antigravity/v1beta')
  })

  it('uses the window origin when no base URL is supplied', () => {
    const files = build({ client: 'opencode', baseUrl: '' })
    const parsed = openCodeConfig(files)
    expect(parsed.provider.openai.options.baseURL).toBe(`${window.location.origin}/v1`)
  })

  it.each([
    ['powershell', 'PowerShell', 'Invoke-RestMethod -Method Post'],
    ['cmd', 'Command Prompt', 'curl -X POST'],
    ['unix', 'Terminal', 'curl -X POST'],
  ] as const)('renders the TypeSafe SystemOne %s command', (shell, path, marker) => {
    const files = build({ platform: 'typesafe', client: 'systemone', shell, baseUrl: 'https://api.example.com/v1' })
    expect(files.map(item => item.path)).toEqual([path])
    const content = files[0].content
    expect(content).toContain(marker)
    expect(content).toContain('https://api.example.com/v1/systemone')
    expect(content).toContain('Bearer sk-test')
    expect(content).toContain('jev-latest')
    if (shell === 'cmd') {
      expect(content).toContain('^')
      expect(content).toContain('\\"model\\":')
    }
  })
})

describe('keyClientTabs', () => {
  it('returns no tabs without a platform and restricts claude_code_only groups', () => {
    expect(keyClientTabs(null)).toEqual([])
    expect(keyClientTabs('openai', true, true)).toEqual(['claude'])
  })

  it('enumerates client tabs per platform and only adds Claude for OpenAI when messages dispatch is allowed', () => {
    expect(keyClientTabs('openai')).toEqual(['codex', 'codex-ws', 'opencode'])
    expect(keyClientTabs('openai', false, true)).toEqual(['codex', 'codex-ws', 'claude', 'opencode'])
    expect(keyClientTabs('gemini')).toEqual(['gemini', 'codex', 'opencode'])
    expect(keyClientTabs('antigravity')).toEqual(['claude', 'gemini', 'codex', 'opencode'])
    expect(keyClientTabs('grok')).toEqual(['grok', 'claude', 'codex', 'opencode'])
    expect(keyClientTabs('typesafe')).toEqual(['systemone'])
    expect(keyClientTabs('unknown')).toEqual(['claude', 'codex', 'opencode'])
  })
})
