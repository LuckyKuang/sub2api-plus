import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { saveAs } from 'file-saver'
import type { ApiKey } from '@/types'
import { fetchCodexModelsManifest } from '@/api/codex'
import { buildCodexModelCatalogUrl } from '@/api/codex'
import { Button } from '@/components/common/primitives'
import { Select } from '@/components/common/Select'
import { Dialog } from '@/components/common/overlay'
import { NativeAccessFields } from './UserKeyTools'
import { buildKeyConfigFiles, keyClientTabs, type CodexAuthMode, type KeyShell } from './userKeyConfig'

interface UseKeyWizardProps {
  apiKey: ApiKey
  baseUrl?: string
  onClose: () => void
}

export function UseKeyWizard({ apiKey, baseUrl = '', onClose }: UseKeyWizardProps) {
  const { t } = useTranslation()
  const platform = apiKey.group?.platform || null
  const tabs = useMemo(() => keyClientTabs(platform, apiKey.group?.claude_code_only, apiKey.group?.allow_messages_dispatch), [platform, apiKey.group?.claude_code_only, apiKey.group?.allow_messages_dispatch])
  const defaultClient = platform === 'openai' ? 'codex' : platform === 'grok' ? 'grok' : platform === 'gemini' ? 'gemini' : platform === 'antigravity' ? 'claude' : platform === 'typesafe' ? 'systemone' : 'claude'
  const [client, setClient] = useState(defaultClient)
  const [shell, setShell] = useState<KeyShell>('unix')
  const [authMode, setAuthMode] = useState<CodexAuthMode>('api-key')
  const [catalogMode, setCatalogMode] = useState<'remote' | 'file'>('remote')
  const [manifestState, setManifestState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [manifest, setManifest] = useState<{ content: string; modelCount: number; responseBytes: number } | null>(null)
  const [copied, setCopied] = useState<number | null>(null)
  const [copyError, setCopyError] = useState(false)
  const request = useRef<AbortController | null>(null)
  const sequence = useRef(0)
  const aggregate = apiKey.group_binding_mode === 'all' || apiKey.group_binding_mode === 'custom'
  const native = aggregate || platform === 'composite'
  const showCatalog = client === 'codex' || (platform === 'openai' && client === 'codex-ws')
  const oversized = (manifest?.responseBytes || 0) > 1024 * 1024

  useEffect(() => {
    setClient(defaultClient); setShell('unix'); setAuthMode('api-key')
  }, [defaultClient])
  useEffect(() => {
    sequence.current += 1; request.current?.abort(); request.current = null
    setManifestState('idle'); setManifest(null); setCatalogMode('remote')
  }, [showCatalog, platform, baseUrl, apiKey.key])
  useEffect(() => () => { sequence.current += 1; request.current?.abort() }, [])
  useEffect(() => {
    if (copied === null) return
    const timer = window.setTimeout(() => setCopied(null), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const files = useMemo(() => buildKeyConfigFiles({ platform: platform || '', client, shell, baseUrl, apiKey: apiKey.key, authMode, catalogContent: manifest?.content || '', catalogMode }), [platform, client, shell, baseUrl, apiKey.key, authMode, manifest, catalogMode])
  const localCatalogPath = shell === 'windows' ? '%userprofile%\\.codex\\codex-models.json' : '~/.codex/codex-models.json'
  const shellTabs: Array<{ value: KeyShell; label: string }> = client === 'codex' || client === 'codex-ws' || client === 'grok'
    ? [{ value: 'unix', label: 'macOS / Linux' }, { value: 'windows', label: 'Windows' }]
    : [{ value: 'unix', label: 'macOS / Linux' }, { value: 'cmd', label: 'Windows CMD' }, { value: 'powershell', label: 'PowerShell' }]

  const loadManifest = async () => {
    if (!showCatalog || !apiKey.key || manifestState === 'loading') return
    request.current?.abort()
    const controller = new AbortController(); request.current = controller
    const id = ++sequence.current
    setManifestState('loading')
    try {
      const result = await fetchCodexModelsManifest(baseUrl, apiKey.key, controller.signal)
      if (id !== sequence.current) return
      setManifest(result)
      if (result.responseBytes > 1024 * 1024) setCatalogMode('file')
      setManifestState('ready')
    } catch (error) {
      if (id !== sequence.current || (error as { name?: string })?.name === 'AbortError') return
      setManifestState('error')
    } finally { if (id === sequence.current) request.current = null }
  }
  const copy = async (content: string, index: number) => {
    try { await navigator.clipboard.writeText(content); setCopied(index); setCopyError(false) } catch { setCopyError(true) }
  }
  const description = client === 'codex' && !['openai', 'grok', 'deepseek', 'minimax', 'composite'].includes(platform || '') ? 'keys.useKeyModal.routedCodex.description'
    : platform === 'openai' ? client === 'claude' ? 'keys.useKeyModal.description' : 'keys.useKeyModal.openai.description'
      : platform === 'gemini' ? 'keys.useKeyModal.gemini.description'
        : platform === 'antigravity' ? 'keys.useKeyModal.antigravity.description'
          : platform === 'grok' ? client === 'claude' ? 'keys.useKeyModal.grok.claudeDescription' : client === 'codex' ? 'keys.useKeyModal.grok.codexDescription' : 'keys.useKeyModal.grok.description'
            : platform === 'deepseek' ? client === 'codex' ? 'keys.useKeyModal.deepseek.codexDescription' : 'keys.useKeyModal.deepseek.description'
              : platform === 'minimax' ? client === 'codex' ? 'keys.useKeyModal.minimax.codexDescription' : 'keys.useKeyModal.minimax.description'
                : platform === 'typesafe' ? 'keys.useKeyModal.typesafe.description' : 'keys.useKeyModal.description'
  const note = client === 'codex' && !['openai', 'grok', 'deepseek', 'minimax', 'composite'].includes(platform || '') ? 'keys.useKeyModal.routedCodex.note'
    : platform === 'openai' ? client === 'claude' ? 'keys.useKeyModal.note' : shell === 'windows' ? 'keys.useKeyModal.openai.noteWindows' : 'keys.useKeyModal.openai.note'
      : platform === 'gemini' ? 'keys.useKeyModal.gemini.note'
        : platform === 'antigravity' ? client === 'claude' ? 'keys.useKeyModal.antigravity.claudeNote' : 'keys.useKeyModal.antigravity.geminiNote'
          : platform === 'grok' ? client === 'claude' ? 'keys.useKeyModal.grok.claudeNote' : client === 'codex' ? shell === 'windows' ? 'keys.useKeyModal.grok.codexNoteWindows' : 'keys.useKeyModal.grok.codexNote' : ['cmd', 'powershell', 'windows'].includes(shell) ? 'keys.useKeyModal.grok.noteWindows' : 'keys.useKeyModal.grok.note'
            : platform === 'deepseek' ? client === 'codex' ? 'keys.useKeyModal.deepseek.codexNote' : 'keys.useKeyModal.note'
              : platform === 'minimax' ? client === 'codex' ? 'keys.useKeyModal.minimax.codexNote' : 'keys.useKeyModal.note'
                : platform === 'typesafe' ? 'keys.useKeyModal.typesafe.note' : 'keys.useKeyModal.note'

  return <Dialog open onClose={onClose} title={t('keys.useKeyModal.title')} width="wide" footer={<Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>}>
    <div className="space-y-4">
      {aggregate && <p className="text-sm surface-muted">{t('keys.aggregateUsageHint')}</p>}
      {!platform && !aggregate ? <div className="rounded-lg bg-amber-500/10 p-4"><p className="font-medium">{t('keys.useKeyModal.noGroupTitle')}</p><p className="mt-1 text-sm surface-muted">{t('keys.useKeyModal.noGroupDescription')}</p></div>
        : native ? <NativeAccessFields groupId={apiKey.group_id} aggregateKeyId={aggregate ? apiKey.id : undefined} conversionEnabled={apiKey.conversion_enabled || false} client={apiKey.default_client || ''} endpoint={apiKey.default_endpoint || ''} baseUrl={baseUrl} apiKey={apiKey.key} editable={false} onConversionEnabledChange={() => undefined} onClientChange={() => undefined} onEndpointChange={() => undefined} />
          : <>
            <p className="text-sm surface-muted">{t(description)}</p>
            <div className="overflow-x-auto"><div className="card-tabs inline-flex min-w-max" role="tablist" aria-label="Client">{tabs.map(id => <button key={id} type="button" role="tab" aria-selected={client === id} className="card-tab" onClick={() => { setClient(id); setShell('unix') }}>{t(`keys.useKeyModal.cliTabs.${id === 'codex-ws' ? 'codexCliWs' : id === 'systemone' ? 'systemOne' : id === 'grok' ? 'grokCli' : id === 'gemini' ? 'geminiCli' : id === 'opencode' ? 'opencode' : id === 'codex' ? 'codexCli' : 'claudeCode'}`)}</button>)}</div></div>
            {platform === 'openai' && ['codex', 'codex-ws'].includes(client) && <p className="text-xs surface-muted" data-testid="codex-transport-hint">{t(client === 'codex-ws' ? 'keys.useKeyModal.openai.wsTransportHint' : 'keys.useKeyModal.openai.httpTransportHint')}</p>}
            {platform === 'openai' && ['codex', 'codex-ws'].includes(client) && <section className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent"><p className="modal-section-title">{t('keys.useKeyModal.openai.authModeTitle')}</p><p className="mt-0.5 text-xs surface-muted">{t('keys.useKeyModal.openai.authModeDescription')}</p><div className="mt-2 grid grid-cols-2 gap-1 rounded-lg surface-inset p-1" role="radiogroup" aria-label={t('keys.useKeyModal.openai.authModeTitle')}>{([['legacy', 'authModeLegacy'], ['api-key', 'authModeApiKey']] as const).map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={authMode === value} data-testid={`codex-auth-mode-${value}`} className={`rounded-lg px-3 py-2 text-sm ${authMode === value ? 'surface-inset text-primary-700' : 'surface-muted'}`} onClick={() => setAuthMode(value)}>{t(`keys.useKeyModal.openai.${label}`)}</button>)}</div>{authMode === 'api-key' && <p data-testid="codex-api-key-restart-notice" className="mt-3 rounded-lg bg-amber-500/10 p-3 text-xs">{t('keys.useKeyModal.openai.authModeApiKeyRestartNotice')}</p>}</section>}
            {client !== 'opencode' && <div className="overflow-x-auto"><div className="card-tabs inline-flex min-w-max" role="tablist" aria-label="Tabs">{shellTabs.map(item => <button key={item.value} type="button" role="tab" aria-selected={shell === item.value} className="card-tab" onClick={() => setShell(item.value)}>{item.label}</button>)}</div></div>}
            <div className="space-y-4">{files.map((file, index) => <section key={`${file.path}-${index}`} className="surface-subcard overflow-hidden"><div className="flex items-center justify-between gap-3 surface-inset px-4 py-2"><span className="truncate font-mono text-xs surface-muted">{file.path}</span><Button size="sm" variant="secondary" onClick={() => void copy(file.content, index)}>{copied === index ? t('keys.useKeyModal.copied') : t('keys.useKeyModal.copy')}</Button></div>{file.hint && <p className="px-4 pt-2 text-xs text-amber-600">{t(file.hint)}</p>}<pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all p-4 text-xs"><code>{file.content}</code></pre></section>)}</div>
            {copyError && <p role="alert" className="text-sm text-red-600">{t('common.copyFailed')}</p>}
            {showCatalog && <section className="surface-subcard overflow-hidden" data-testid="codex-model-catalog"><div className="flex flex-col gap-3 p-4 sm:flex-row sm:justify-between"><div className="min-w-0"><h3 className="text-sm font-medium">{t('keys.useKeyModal.codexModelCatalog.title')}</h3><p className="mt-1 text-xs surface-muted">{t('keys.useKeyModal.codexModelCatalog.description')}</p><p className="mt-1 truncate font-mono text-xs surface-muted">{catalogMode === 'remote' ? buildCodexModelCatalogUrl(baseUrl) : localCatalogPath}</p><Select value={catalogMode} ariaLabel={t('keys.useKeyModal.codexModelCatalog.mode')} searchable={false} onChange={value => setCatalogMode(value === 'file' ? 'file' : 'remote')} options={[{ value: 'remote', label: t('keys.useKeyModal.codexModelCatalog.remote'), disabled: oversized }, { value: 'file', label: t('keys.useKeyModal.codexModelCatalog.local') }]} />{oversized && <p className="mt-2 text-xs text-amber-600">{t('keys.useKeyModal.codexModelCatalog.oversized')}</p>}</div>{manifestState === 'ready' ? <Button onClick={() => manifest && saveAs(new Blob([manifest.content], { type: 'application/json;charset=utf-8' }), 'codex-models.json')}>{t('keys.useKeyModal.codexModelCatalog.download')}</Button> : <Button data-testid="codex-model-catalog-fetch" loading={manifestState === 'loading'} onClick={() => void loadManifest()}>{manifestState === 'error' ? t('keys.useKeyModal.codexModelCatalog.retry') : t('keys.useKeyModal.codexModelCatalog.fetch')}</Button>}</div>{manifestState === 'ready' && <p className="border-t border-[var(--surface-edge)] px-4 py-2 text-xs text-emerald-700">{t('keys.useKeyModal.codexModelCatalog.modelsCount', { count: manifest?.modelCount || 0 })}</p>}{manifestState === 'error' && <p role="alert" className="border-t border-[var(--surface-edge)] px-4 py-2 text-xs text-red-600">{t('keys.useKeyModal.codexModelCatalog.errorDescription')}</p>}</section>}
            {client !== 'opencode' && <div className="surface-subcard rounded-lg bg-blue-500/10 p-3 text-sm text-blue-700"><p>{t(note)}</p></div>}
          </>}
    </div>
  </Dialog>
}
