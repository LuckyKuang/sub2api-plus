import { useTranslation } from 'react-i18next'
import { useEffect, useId, useRef, useState } from 'react'
import accountsAPI from '@/api/admin/accounts'
import type { GrokModelDiagnostics } from '@/types'
import { Button } from '@/components/common/primitives'
import { JsonBlock, useAdminMutation, useAssistance } from './hooks'

function parseTime(value?: string) {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value.trim())
  if (!match) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}
const attemptLabels: Record<string, string> = { success: 'Last sync succeeded', failed: 'Last sync failed', configured_fallback: 'Using configured fallback' }
const errorLabels: Record<string, string> = { configuration: 'Configuration error', http_error: 'Upstream HTTP error', transport: 'Transport error', invalid_response: 'Invalid upstream response', empty_catalog: 'Upstream returned an empty catalog', too_large: 'Upstream catalog exceeded the size limit', persistence: 'Catalog persistence failed' }

export function GrokModelDiagnosticsPanel({ account, diagnostics, loading = false, dirty = false, refreshFailed = false, canSync = false, syncing = false, onSync }: {
  account?: { id: number }
  diagnostics?: GrokModelDiagnostics | null
  loading?: boolean
  dirty?: boolean
  refreshFailed?: boolean
  canSync?: boolean
  syncing?: boolean
  onSync?: () => void
}) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const [current, setCurrent] = useState<GrokModelDiagnostics | null>(diagnostics ?? null)
  const [failed, setFailed] = useState(false)
  const [details, setDetails] = useState(false)
  const [differences, setDifferences] = useState(false)
  const [now, setNow] = useState(Date.now())
  const detailsId = useId()
  const generation = useRef(0)
  const accountId = account?.id
  useEffect(() => {
    generation.current += 1
    setCurrent(diagnostics ?? null)
    setFailed(false)
  }, [accountId, diagnostics])
  useEffect(() => {
    setDetails(false); setDifferences(false)
  }, [accountId])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const sync = useAdminMutation({ mutate: () => accountsAPI.syncUpstreamModels(accountId!), onSuccess: result => {
    if (result.grok_model_diagnostics) setCurrent(result.grok_model_diagnostics)
    setFailed(false)
  }, onError: () => setFailed(true) })
  const fetched = parseTime(current?.fetched_at)
  const expires = parseTime(current?.expires_at)
  const effective = !current || current.state === 'unknown' || (current.state === 'fresh' && (fetched == null || fetched > now || expires == null)) ? 'unknown' : current.state === 'fresh' && expires != null && now >= expires ? 'stale' : current.state
  const attempt = current?.last_attempt?.status ?? ''
  const historical = effective !== 'fresh'
  const missing = effective === 'fresh' ? (current?.mappings ?? []).filter(item => item.status === 'not_listed') : []
  let host = ''
  try { host = new URL(current?.endpoint ?? '').host } catch { /* invalid endpoint is diagnostic data, not a render failure */ }
  const mappingStatus = (status: string) => status === 'out_of_scope' ? 'Out of scope' : status === 'unverifiable' ? 'Unverifiable' : status === 'not_listed' ? (effective === 'fresh' ? 'Not listed upstream' : 'Historical comparison') : status === 'listed' ? (effective === 'fresh' ? 'Currently listed' : 'Historical comparison') : status
  const headline = effective === 'unknown' ? 'Unknown catalog state' : effective === 'stale' ? 'Stale historical catalog' : effective === 'source_changed' ? 'Source changed; showing historical catalog' : attempt === 'failed' ? 'Refresh failed; previous valid catalog retained' : attempt === 'configured_fallback' ? 'Using configured fallback' : 'Fresh upstream catalog'
  return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" data-testid="grok-model-diagnostics">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">{t('adminConsole.grokModelCatalog', { defaultValue: 'Grok model catalog' })}</h3><p className={`text-xs ${effective === 'fresh' && attempt === 'success' ? 'text-emerald-600' : 'text-amber-600'}`}>{headline}</p>{!historical && <p className="text-xs surface-muted">{current?.models.length ?? 0} models{host ? ` · ${host}` : ''}</p>}</div>{canSync ? <Button size="sm" variant="secondary" data-testid="grok-diagnostics-sync" loading={syncing} disabled={syncing || loading} onClick={onSync}>{t('admin.accounts.grokModelDiagnostics.syncCatalog')}</Button> : account ? <Button size="sm" variant="secondary" loading={sync.isPending} disabled={readOnly} onClick={() => { setFailed(false); sync.mutate() }}>{t('adminConsole.syncSavedConfiguration', { defaultValue: 'Sync saved configuration' })}</Button> : null}</div>
    {loading && <p role="status" className="text-xs surface-muted">{t('common.loading')}</p>}
    {refreshFailed && <p data-testid="grok-diagnostics-refresh-failed" role="alert" className="text-xs text-red-600">{t('admin.accounts.grokModelDiagnostics.refreshFailed')}</p>}
    {failed && <p role="alert" className="text-xs text-red-600">{t('adminConsole.catalogRefreshFailedThePreviousValidCatalog', { defaultValue: 'Catalog refresh failed. The previous valid catalog is still shown.' })}</p>}
    {(attempt === 'failed' || attempt === 'configured_fallback' || historical) && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
      {attempt === 'failed' && <p>{errorLabels[current?.last_attempt?.error_code ?? ''] ?? 'Last sync failed'}</p>}
      {attempt === 'configured_fallback' && <p>{t('adminConsole.upstreamDiscoveryIsUsingTheConfiguredFallback', { defaultValue: 'Upstream discovery is using the configured fallback.' })}</p>}
      {effective === 'fresh' && attempt !== 'success' && <p>{t('adminConsole.thePreviousValidCatalogRemainsUsable', { defaultValue: 'The previous valid catalog remains usable.' })}</p>}
      {historical && <p>{t('adminConsole.theseModelsAreHistoricalObservationsNotA', { defaultValue: 'These models are historical observations, not a current upstream listing.' })}</p>}
    </div>}
    {!!missing.length && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200"><p>{missing.length} saved mapping(s) are not listed by the current catalog.</p><Button size="sm" variant="ghost" onClick={() => setDifferences(value => !value)}>{differences ? t('admin.accounts.grokModelDiagnostics.hideDifferences', { defaultValue: 'Hide differences' }) : t('admin.accounts.grokModelDiagnostics.viewDifferences', { defaultValue: 'View differences' })}</Button>{differences && <ul className="mt-2 space-y-1">{missing.map((item, index) => <li key={`${item.requested}-${index}`} className="font-mono">{item.requested}{item.upstream ? ` → ${item.upstream}` : ''}</li>)}</ul>}</div>}
    <Button size="sm" variant="ghost" data-testid="grok-diagnostics-details-toggle" aria-expanded={details} aria-controls={detailsId} onClick={() => setDetails(value => !value)}>{details ? t('common.hide', { defaultValue: 'Hide' }) : t('common.show', { defaultValue: 'Show' })} diagnostics</Button>
    {details && <div id={detailsId} data-testid="grok-diagnostics-details" className="space-y-3 border-t border-[var(--surface-edge)] pt-3">
      <dl className="grid gap-2 text-xs sm:grid-cols-3"><div><dt className="surface-muted">{t('adminConsole.sourceEndpoint', { defaultValue: 'Source endpoint' })}</dt><dd className="break-all font-mono">{current?.endpoint || 'Unknown'}</dd></div><div><dt className="surface-muted">{t('admin.accounts.grokModelDiagnostics.lastSuccess', { defaultValue: 'Last success' })}</dt><dd>{fetched != null && fetched <= now ? new Date(fetched).toLocaleString() : t('common.unknown', { defaultValue: 'Unknown' })}</dd></div><div><dt className="surface-muted">{t('adminConsole.lastAttempt', { defaultValue: 'Last attempt' })}</dt><dd>{current?.last_attempt ? `${attemptLabels[current.last_attempt.status] ?? current.last_attempt.status} · ${new Date(current.last_attempt.finished_at).toLocaleString()}` : t('common.unknown', { defaultValue: 'Unknown' })}</dd></div></dl>
      <div><h4 className="text-sm font-medium">{historical ? t('adminConsole.historicalModels', { defaultValue: 'Historical models' }) : t('adminConsole.upstreamModels', { defaultValue: 'Upstream models' })}</h4><ul className="mt-1 max-h-48 space-y-1 overflow-auto font-mono text-xs">{current?.models.map(model => <li key={model} className="break-all">{model}</li>)}</ul></div>
      <div><h4 className="text-sm font-medium">{t('adminConsole.savedMappings', { defaultValue: 'Saved mappings' })}</h4><ul className="mt-1 space-y-1 text-xs">{current?.mappings.map((item, index) => <li key={`${item.requested}-${index}`} className="break-all"><span className="font-mono">{item.requested}</span>{item.upstream && <> → <span className="font-mono">{item.upstream}</span></>} <span className="surface-muted">({mappingStatus(item.status)})</span></li>)}</ul></div>
      <JsonBlock value={current} />
    </div>}
    {dirty && <p data-testid="grok-diagnostics-dirty" className="px-4 pb-3 text-xs surface-muted">{t('admin.accounts.grokModelDiagnostics.savedConfigHint')}</p>}
  </section>
}
