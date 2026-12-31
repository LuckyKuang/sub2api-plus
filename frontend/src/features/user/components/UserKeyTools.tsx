import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { ApiKey } from '@/types'
import {
  KEY_TEST_IMAGE_TIMEOUT_MS, KEY_TEST_PROMPT, KEY_TEST_TIMEOUT_MS,
  accessPathForKey, buildCandidates, buildTestRequest, classifyFailure,
  extractOutputImages, extractOutputText, fetchNativeAccess, hasErrorEnvelope,
  isImageTestCandidate, isSupportedTestEndpoint, requestIdFromPayload,
  type KeyTestFailureReason, type KeyTestProtocol,
} from '@/api/keyTest'
import { fetchOne, getEntry } from '@/utils/ipGeoLookup'
import { Badge, Button, Textarea } from '@/components/common/primitives'
import { Select } from '@/components/common/Select'
import { Dialog } from '@/components/common/overlay'
import { useReadOnly } from './UserUI'
import { userQueryKey } from '../hooks/useUserData'

export function IpGeoCell({ ip }: { ip: string }) {
  const { t } = useTranslation()
  const [, refresh] = useState(0)
  const entry = getEntry(ip)
  const load = (force = false) => { void fetchOne(ip, force).then(() => refresh(value => value + 1)) }
  const detail = entry.detail
  const tooltip = detail ? [
    detail.organization ? `${t('usage.ipGeo.detailOrg')}: ${detail.organization}` : '',
    detail.timezone ? `${t('usage.ipGeo.detailTimezone')}: ${detail.timezone}` : '',
    detail.accuracy != null ? `${t('usage.ipGeo.detailAccuracy')}: ${detail.accuracy}km` : '',
    detail.latitude && detail.longitude ? `${t('usage.ipGeo.detailCoordinates')}: ${detail.latitude}, ${detail.longitude}` : '',
  ].filter(Boolean).join('\n') : ''
  if (entry.status === 'idle' || entry.status === 'error') return <div className="mt-0.5 text-xs"><button type="button" className={entry.status === 'error' ? 'text-red-600 underline decoration-dashed underline-offset-2' : 'text-primary-600 underline decoration-dashed underline-offset-2'} onClick={() => load()}>{t(entry.status === 'error' ? 'usage.ipGeo.failed' : 'usage.ipGeo.fetch')}</button></div>
  if (entry.status === 'loading') return <div className="mt-0.5 text-xs surface-muted">{t('usage.ipGeo.fetching')}</div>
  if (entry.status === 'private') return <div className="mt-0.5 text-xs surface-muted">{t('usage.ipGeo.private')}</div>
  return <div className="mt-0.5 flex items-center gap-1 text-xs">
    <button type="button" className="truncate underline decoration-dotted underline-offset-2 surface-muted" title={tooltip} onClick={() => window.open(`https://www.iplocation.net/ip-lookup?query=${encodeURIComponent(ip)}`, '_blank', 'noopener,noreferrer')}>{entry.label}</button>
    <Button size="sm" variant="ghost" className="h-5 min-h-0 px-1" aria-label={t('usage.ipGeo.refreshTitle')} title={t('usage.ipGeo.refreshTitle')} onClick={() => load(true)}>↻</Button>
  </div>
}

const CLIENTS: Record<string, string[]> = {
  codex: ['/v1/responses'], claude: ['/v1/messages'], 'openai-sdk': ['/v1/responses', '/v1/chat/completions'],
  'anthropic-sdk': ['/v1/messages'], opencode: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
  custom: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
}
const CLIENT_NAMES: Record<string, string> = { codex: 'Codex', claude: 'Claude Code', 'openai-sdk': 'OpenAI SDK', 'anthropic-sdk': 'Anthropic SDK', opencode: 'OpenCode' }

export interface NativeAccessFieldsHandle { validate: () => boolean }
interface NativeAccessFieldsProps {
  groupId: number | null
  aggregateKeyId?: number
  conversionEnabled: boolean
  client: string
  endpoint: string
  baseUrl?: string
  apiKey?: string
  editable?: boolean
  onConversionEnabledChange: (value: boolean) => void
  onClientChange: (value: string) => void
  onEndpointChange: (value: string) => void
}

export const NativeAccessFields = forwardRef<NativeAccessFieldsHandle, NativeAccessFieldsProps>(function NativeAccessFields({
  groupId, aggregateKeyId, conversionEnabled, client, endpoint, baseUrl = '', apiKey = '', editable = true,
  onConversionEnabledChange, onClientChange, onEndpointChange,
}, ref) {
  const { t } = useTranslation()
  const [showValidation, setShowValidation] = useState(false)
  const [error, setError] = useState('')
  const path = aggregateKeyId ? `/keys/${aggregateKeyId}/native-access` : groupId ? `/groups/${groupId}/native-access` : ''
  const query = useQuery({ queryKey: userQueryKey('native-access', path), queryFn: ({ signal }) => fetchNativeAccess(path, signal), enabled: !!path })
  const endpoints = query.data?.conversion_endpoints ?? []
  const models = query.data?.models ?? []
  const clientOptions = Object.keys(CLIENTS).map(value => ({ value, label: CLIENT_NAMES[value] || t('nativeAccess.custom'), disabled: !CLIENTS[value]!.some(item => endpoints.includes(item)) }))
  const endpointOptions = endpoints.filter(value => (CLIENTS[client] || []).includes(value)).map(value => ({ value, label: `HTTP ${value}` }))
  const compatibleModels = models.filter(model => (model.conversion_endpoints || []).includes(endpoint))
  const root = (baseUrl || window.location.origin).replace(/\/(?:v1|v1beta)\/?$/, '').replace(/\/+$/, '')
  const sdkBase = endpoint === '/v1/messages' ? root : `${root}/v1`
  const modelName = compatibleModels[0]?.name || 'MODEL'
  const requestUrl = `${root}${endpoint}`
  const shellQuote = (value: string) => "'" + value.replace(/'/g, "'\"'\"'") + "'"
  const example = useMemo(() => {
    const key = apiKey || 'YOUR_API_KEY'
    if (client === 'codex') return `# config.toml\nmodel = ${JSON.stringify(modelName)}\nmodel_provider = "composite"\n[model_providers.composite]\nname = "Composite"\nbase_url = ${JSON.stringify(sdkBase)}\nwire_api = "responses"\nenv_key = "COMPOSITE_API_KEY"\n\n# COMPOSITE_API_KEY=${key}`
    if (client === 'claude') return JSON.stringify({ env: { ANTHROPIC_BASE_URL: sdkBase, ANTHROPIC_AUTH_TOKEN: key, ANTHROPIC_MODEL: modelName } }, null, 2)
    const body = endpoint === '/v1/responses' ? { model: modelName, input: 'Hello' } : endpoint === '/v1/messages' ? { model: modelName, max_tokens: 1024, messages: [{ role: 'user', content: 'Hello' }] } : { model: modelName, messages: [{ role: 'user', content: 'Hello' }] }
    const headers = endpoint === '/v1/messages' ? `-H ${shellQuote(`x-api-key: ${key}`)} \\\n  -H 'anthropic-version: 2023-06-01'` : `-H ${shellQuote(`Authorization: Bearer ${key}`)}`
    return `curl ${shellQuote(requestUrl)} \\\n  ${headers} \\\n  -H 'Content-Type: application/json' \\\n  --data ${shellQuote(JSON.stringify(body))}`
  }, [apiKey, client, endpoint, modelName, requestUrl, sdkBase])
  const setClient = (next: string) => {
    onClientChange(next)
    const candidates = endpoints.filter(item => (CLIENTS[next] || []).includes(item))
    if (!candidates.includes(endpoint)) onEndpointChange(candidates[0] || '')
  }
  useEffect(() => {
    if (query.data && conversionEnabled && !endpoint && editable) setClient(client || 'custom')
    // Only a newly loaded capability payload may choose the initial endpoint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data])
  useEffect(() => { setShowValidation(false); setError('') }, [groupId, aggregateKeyId])
  const valid = !query.isPending && !query.isError && endpointOptions.some(option => option.value === endpoint) && compatibleModels.length > 0
  useImperativeHandle(ref, () => ({ validate: () => { setShowValidation(true); return !conversionEnabled || valid } }), [conversionEnabled, valid])
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setError('') } catch { setError(t('common.copyFailed')) }
  }
  return <section className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent" data-testid="native-access">
    <p className="modal-section-title">{t('nativeAccess.title')}</p><p className="input-hint">{t('nativeAccess.hint')}</p>
    {editable && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="checkbox" data-testid="composite-conversion-toggle" checked={conversionEnabled} onChange={event => { const checked = event.target.checked; onConversionEnabledChange(checked); if (!checked) { onClientChange(''); onEndpointChange('') } else setClient(client || 'custom') }} />{t('nativeAccess.enableConversion')}</label>}
    {!conversionEnabled && <p className="input-hint" data-testid="composite-native-mode">{t('nativeAccess.nativeMode')}</p>}
    {conversionEnabled && <>
      <p className="input-hint">{t('nativeAccess.conversionHint')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select value={client} options={clientOptions} onChange={value => setClient(String(value ?? ''))} ariaLabel={t('nativeAccess.client')} placeholder={t('nativeAccess.client')} searchable={false} clearable={false} disabled={!editable} />
        <Select value={endpoint} options={endpointOptions} onChange={value => onEndpointChange(String(value ?? ''))} ariaLabel={t('nativeAccess.endpoint')} placeholder={t('nativeAccess.endpoint')} searchable={false} clearable={false} disabled={!editable || query.isPending} />
      </div>
      {(error || (showValidation && !valid)) && <p role="alert" className="text-sm text-red-600">{error || t('nativeAccess.noConversion')}</p>}
      {endpoint && <>
        <dl className="space-y-2 text-sm"><div><dt className="surface-muted">{t('nativeAccess.baseUrl')}</dt><dd className="select-all break-all font-mono">{sdkBase}</dd></div><div><dt className="surface-muted">{t('nativeAccess.requestUrl')}</dt><dd className="select-all break-all font-mono">{requestUrl}</dd></div></dl>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => void copy(sdkBase)}>{t('nativeAccess.copyBase')}</Button>{apiKey && <Button size="sm" variant="secondary" onClick={() => void copy(apiKey)}>{t('nativeAccess.copyKey')}</Button>}<Button size="sm" variant="secondary" onClick={() => void copy(example)}>{t('nativeAccess.copyExample')}</Button></div>
        <p className="text-xs surface-muted">{t('nativeAccess.models')}</p>
        <ul className="max-h-40 space-y-1 overflow-auto text-xs">{compatibleModels.map(model => <li key={`${model.platform}:${model.name}`}><span className="font-mono">{model.name}</span> · {model.platform}</li>)}</ul>
        {!query.isPending && !compatibleModels.length && <p className="text-xs surface-muted">{t('nativeAccess.noModels')}</p>}
        <pre className="max-h-64 overflow-auto rounded-lg surface-inset p-3 text-xs"><code>{example}</code></pre>
      </>}
    </>}
    {query.isPending && <p className="text-xs surface-muted">{t('common.loading')}</p>}
    {query.isError && <p role="alert" className="text-sm text-red-600">{t('nativeAccess.loadFailed')}</p>}
    {!conversionEnabled && apiKey && <Button size="sm" variant="secondary" onClick={() => void copy(apiKey)}>{t('nativeAccess.copyKey')}</Button>}
    {!!models.length && <details open={!conversionEnabled} className="text-xs"><summary className="cursor-pointer">{t('nativeAccess.allModels')}</summary><div className="mt-2 space-y-2">{models.map(model => <div key={`${model.platform}:${model.name}`}><span className="font-mono">{model.name}</span> · {model.platform}<div className="break-all surface-muted">{model.endpoints.map(item => `${root}${item}`).join(' · ') || t('nativeAccess.noModels')}</div>{aggregateKeyId && !!model.group_ids?.length && <div className="mt-1 space-y-1" data-testid="aggregate-native-groups"><p className="surface-muted">{t('keys.aggregateGroupHeaders')}</p>{model.group_ids.map(id => <code key={id} className="block select-all">X-Composite-Group-ID: {id}</code>)}</div>}</div>)}</div></details>}
  </section>
})

type BlockedReason = 'readonly' | 'disabled' | 'expired' | 'quota' | 'ungrouped' | 'dedicatedClient' | 'conversionEndpoint'
type TestResult = { status: 'success'; model: string; latencyMs: number; requestId: string; text: string; images: string[] } | { status: 'failure'; model: string; reason: KeyTestFailureReason; requestId: string }

export function KeyTestModal({ apiKey, baseUrl = '', onClose }: { apiKey: ApiKey; baseUrl?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const readOnly = useReadOnly()
  const mode = apiKey.group_binding_mode || 'single'
  const aggregate = mode === 'all' || mode === 'custom'
  const composite = apiKey.group?.platform === 'composite'
  const conversionRequested = composite && !!apiKey.conversion_enabled
  const rawConversion = apiKey.default_endpoint || ''
  const conversionEndpoint = conversionRequested && isSupportedTestEndpoint(rawConversion) ? rawConversion : ''
  const pathPrefix = aggregate || composite ? '' : apiKey.group?.platform === 'antigravity' ? '/antigravity' : ''
  const path = accessPathForKey(apiKey)
  const blockedReason: BlockedReason | '' = readOnly ? 'readonly' : ['inactive', 'disabled'].includes(apiKey.status) ? 'disabled' : apiKey.status === 'expired' || (!!apiKey.expires_at && Date.parse(apiKey.expires_at) <= Date.now()) ? 'expired' : apiKey.status === 'quota_exhausted' || (apiKey.quota > 0 && apiKey.quota_used >= apiKey.quota) ? 'quota' : !aggregate && apiKey.group_id == null ? 'ungrouped' : !aggregate && apiKey.group?.claude_code_only ? 'dedicatedClient' : conversionRequested && !conversionEndpoint ? 'conversionEndpoint' : ''
  const candidatesQuery = useQuery({ queryKey: userQueryKey('key-test-candidates', apiKey.id, path, conversionEndpoint, pathPrefix), queryFn: ({ signal }) => fetchNativeAccess(path!, signal), enabled: !blockedReason && !!path })
  const candidates = useMemo(() => buildCandidates(candidatesQuery.data?.models ?? [], { conversionEndpoint, pathPrefix }), [candidatesQuery.data, conversionEndpoint, pathPrefix])
  const [selectedId, setSelectedId] = useState('')
  const [prompt, setPrompt] = useState(KEY_TEST_PROMPT)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<TestResult | null>(null)
  const sequence = useRef(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => { setSelectedId(candidates[0]?.id || '') }, [candidates])
  useEffect(() => () => { sequence.current += 1; controller.current?.abort() }, [])
  useEffect(() => { if (!blockedReason) return; sequence.current += 1; controller.current?.abort(); setTesting(false); setResult(null) }, [blockedReason])
  const selected = candidates.find(candidate => candidate.id === selectedId)
  const imageTest = !!selected && isImageTestCandidate(selected)
  useEffect(() => { setResult(null) }, [selectedId, prompt])
  const scope = aggregate ? mode === 'all' ? t('keys.testModal.scopeAll') : t('keys.testModal.scopeCustom', { count: apiKey.aggregate_group_ids?.length || 0 }) : apiKey.group_id == null ? t('keys.testModal.scopeUngrouped') : t('keys.testModal.scopeSingle', { name: apiKey.group?.name || `#${apiKey.group_id}` })
  const noCapability = aggregate && mode === 'custom' && !apiKey.aggregate_group_ids?.length ? t('keys.testModal.emptyScope') : t('keys.testModal.noCapability')
  const protocolLabels: Record<KeyTestProtocol, string> = { responses: t('keys.testModal.protocol.responses'), chat: t('keys.testModal.protocol.chat'), messages: t('keys.testModal.protocol.messages'), gemini: t('keys.testModal.protocol.gemini'), images: t('keys.testModal.protocol.images') }
  const failureLabels: Record<KeyTestFailureReason, string> = {
    auth: t('keys.testModal.failure.auth'), access: t('keys.testModal.failure.access'), quota: t('keys.testModal.failure.quota'), rate: t('keys.testModal.failure.rate'), model: t('keys.testModal.failure.model'), upstream: t('keys.testModal.failure.upstream'), invalidRequest: t('keys.testModal.failure.invalidRequest'), policy: t('keys.testModal.failure.policy'), clientRestriction: t('keys.testModal.failure.clientRestriction'), network: t('keys.testModal.failure.network'), timeout: t('keys.testModal.failure.timeout'), noText: t('keys.testModal.failure.noText'), noImage: t('keys.testModal.failure.noImage'), unknown: t('keys.testModal.failure.unknown'),
  }
  const start = async () => {
    if (!selected || !prompt.trim() || blockedReason || testing) return
    const current = ++sequence.current
    controller.current?.abort()
    const active = new AbortController(); controller.current = active
    setTesting(true); setResult(null)
    let timedOut = false
    const timer = window.setTimeout(() => { timedOut = true; active.abort() }, imageTest ? KEY_TEST_IMAGE_TIMEOUT_MS : KEY_TEST_TIMEOUT_MS)
    const startedAt = performance.now()
    let requestId = ''
    const fail = (reason: KeyTestFailureReason) => { if (current === sequence.current) setResult({ status: 'failure', model: selected.model, reason, requestId }) }
    try {
      const request = buildTestRequest(baseUrl, apiKey.key, selected, prompt.trim())
      const response = await fetch(request.url, { method: 'POST', headers: request.headers, body: request.body, signal: active.signal, credentials: 'omit', cache: 'no-store' })
      requestId = (response.headers.get('X-Request-ID') || response.headers.get('X-Request-Id') || '').trim().slice(0, 128)
      const text = await response.text()
      if (current !== sequence.current) return
      if (active.signal.aborted) { if (timedOut) fail('timeout'); return }
      let payload: unknown = null
      try { payload = text.trim() ? JSON.parse(text) : null } catch { /* malformed success is not a pass */ }
      requestId = (requestId || requestIdFromPayload(payload)).slice(0, 128)
      if (!response.ok) { fail(classifyFailure(response.status, payload)); return }
      if (hasErrorEnvelope(payload)) { const reason = classifyFailure(response.status, payload); fail(reason === 'unknown' ? imageTest ? 'noImage' : 'noText' : reason); return }
      const output = extractOutputText(selected.protocol, payload)
      const images = extractOutputImages(selected.protocol, payload)
      if (imageTest ? !images.length : !output.trim() && !images.length) { fail(imageTest ? 'noImage' : 'noText'); return }
      setResult({ status: 'success', model: selected.model, latencyMs: Math.round(performance.now() - startedAt), requestId, text: output, images })
    } catch { if (current === sequence.current) fail(timedOut ? 'timeout' : 'network') }
    finally { window.clearTimeout(timer); if (current === sequence.current) { setTesting(false); controller.current = null } }
  }
  return <Dialog open onClose={onClose} title={t('keys.testModal.title')} footer={<div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs surface-muted" data-testid="key-test-cost-hint">{t('keys.testModal.costHint')}</p><div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>{t('common.close')}</Button><Button data-testid="key-test-start" loading={testing} disabled={!selected || !prompt.trim() || !!blockedReason || candidatesQuery.isPending || candidatesQuery.isError} onClick={() => void start()}>{testing ? t('keys.testModal.testing') : t('keys.testModal.start')}</Button></div></div>}>
    <div className="space-y-4">
      <div className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent" data-testid="key-test-summary"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold">{apiKey.name}</p><p className="mt-1 text-xs surface-muted" data-testid="key-test-scope">{scope}</p></div><Badge tone={apiKey.status === 'active' ? 'success' : 'neutral'}>{t(`keys.status.${apiKey.status}`)}</Badge></div></div>
      {blockedReason && <p role="alert" data-testid="key-test-blocked" className="rounded-lg bg-amber-500/10 p-3 text-sm">{t(`keys.testModal.blocked.${blockedReason}`)}</p>}
      {!blockedReason && (candidatesQuery.isPending ? <p data-testid="key-test-loading">{t('keys.testModal.loading')}</p> : candidatesQuery.isError ? <div role="alert" data-testid="key-test-load-error"><p>{t('keys.testModal.loadFailed')}</p><Button size="sm" variant="secondary" className="mt-2" data-testid="key-test-retry" onClick={() => void candidatesQuery.refetch()}>{t('keys.testModal.retry')}</Button></div> : !candidates.length ? <p role="alert" data-testid="key-test-no-capability" className="rounded-lg bg-amber-500/10 p-3 text-sm">{noCapability}</p> : <>
        <Select value={selectedId} options={candidates.map(candidate => ({ value: candidate.id, label: candidate.model, description: protocolLabels[candidate.protocol] }))} onChange={value => setSelectedId(String(value ?? ''))} ariaLabel={t('keys.testModal.model')} placeholder={t('keys.testModal.modelPlaceholder')} disabled={testing} />
        {selected && <p className="input-hint" data-testid="key-test-endpoint">{t('keys.testModal.endpointHint', { protocol: protocolLabels[selected.protocol], endpoint: `${selected.pathPrefix}${selected.endpoint}` })}</p>}
        <Textarea label={t('keys.testModal.prompt')} hint={t(imageTest ? 'keys.testModal.imagePromptHint' : 'keys.testModal.promptHint')} value={prompt} onChange={setPrompt} disabled={testing} rows={3} data-testid="key-test-prompt" />
        {result && <div role="status" data-testid="key-test-result" className={result.status === 'success' ? 'card-enter rounded-lg bg-linear-to-br from-emerald-500/15 to-transparent p-3 text-sm text-emerald-700 dark:text-emerald-300' : 'card-enter rounded-lg bg-linear-to-br from-rose-500/15 to-transparent p-3 text-sm text-rose-600 dark:text-rose-300'}><p className="font-medium">{t(result.status === 'success' ? 'keys.testModal.passed' : 'keys.testModal.failed')}</p>{result.status === 'success' ? <p className="mt-1" data-testid="key-test-success-detail">{t('keys.testModal.successDetail', { model: result.model, ms: result.latencyMs })}</p> : <p className="mt-1" data-testid="key-test-failure-reason">{failureLabels[result.reason]}</p>}{result.status === 'failure' && result.requestId && <p className="mt-1 break-all font-mono text-xs" data-testid="key-test-request-id">{t('keys.testModal.requestId', { id: result.requestId })}</p>}</div>}
        {result?.status === 'success' && <section className="modal-section" aria-label={t('keys.testModal.response')}><h4 className="modal-section-title">{t('keys.testModal.response')}</h4>{result.text && <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm" data-testid="key-test-output-text">{result.text}</p>}<div className="grid gap-3 sm:grid-cols-2">{result.images.map((image, index) => <img key={image} src={image} alt={t('keys.testModal.generatedImage', { index: index + 1 })} referrerPolicy="no-referrer" className="mx-auto max-h-96 max-w-full rounded-lg object-contain" data-testid="key-test-output-image" onError={() => setResult(current => { if (current?.status !== 'success') return current; const images = current.images.filter(item => item !== image); return images.length ? { ...current, images } : { status: 'failure', model: current.model, reason: 'noImage', requestId: current.requestId } })} />)}</div></section>}
      </>)}
    </div>
  </Dialog>
}
