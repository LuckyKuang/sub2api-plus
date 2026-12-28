import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Textarea } from '@/components/common/primitives'
import { riskAPI } from '../api'

export interface APIKeyStatus { index: number; key_hash: string; masked: string; status: string; failure_count: number; success_count: number; last_error?: string; configured?: boolean; frozen_until?: string }
export interface KeyManagerValue { keys: string; mode: 'append' | 'replace'; clear: boolean; deletedHashes: string[] }
export const parseAPIKeys = (value: string) => [...new Set(value.split(/[\n,]/).map(key => key.trim()).filter(Boolean))]

export default function APIKeyManager({ count = 0, statuses = [], value, onChange }: { count?: number; statuses?: APIKeyStatus[]; value: KeyManagerValue; onChange: (value: KeyManagerValue) => void }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [testing, setTesting] = useState(false)
  const [tested, setTested] = useState<APIKeyStatus[] | null>(null)
  const [testError, setTestError] = useState(false)
  const test = async (useInput: boolean) => {
    setTesting(true); setTestError(false)
    try { const result = await riskAPI.testKeys(useInput ? { api_keys: parseAPIKeys(value.keys) } : {}); setTested(result.items as unknown as APIKeyStatus[]) }
    catch { setTested([]); setTestError(true) }
    finally { setTesting(false) }
  }
  const rows = (tested ?? statuses).filter(row => !value.deletedHashes.includes(row.key_hash))
  const keys = parseAPIKeys(value.keys)
  const effectiveCount = Math.max(0, count - value.deletedHashes.length)
  const setMode = (mode: 'append' | 'replace') => onChange({ ...value, mode, clear: false })
  return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4" data-testid="api-key-manager">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t('admin.riskControl.apiKeys')}</h3><span className="text-xs surface-muted">{t('admin.riskControl.storedApiKeyCount', { count: effectiveCount })} · {t('admin.riskControl.inputApiKeyCount', { count: keys.length })}</span></div>
    <div className="flex flex-wrap gap-2"><Button size="sm" variant={value.mode === 'append' ? 'primary' : 'secondary'} disabled={value.clear} onClick={() => setMode('append')}>{t('admin.riskControl.apiKeysModeAppend')}</Button><Button size="sm" variant={value.mode === 'replace' ? 'primary' : 'secondary'} disabled={value.clear} onClick={() => setMode('replace')}>{t('admin.riskControl.apiKeysModeReplace')}</Button><Button size="sm" variant="secondary" onClick={() => onChange({ ...value, clear: !value.clear, mode: value.clear ? value.mode : 'append', deletedHashes: value.clear ? value.deletedHashes : [] })}>{t(value.clear ? 'admin.riskControl.keepApiKey' : 'admin.riskControl.clearApiKey')}</Button></div>
    <p className="text-xs surface-muted">{t(value.mode === 'replace' ? 'admin.riskControl.apiKeysModeReplaceHint' : 'admin.riskControl.apiKeysModeAppendHint')}</p>
    {value.clear ? <p role="status" className="text-sm text-red-600">{t('admin.riskControl.apiKeyWillClear')}</p> : <><Textarea label={t('admin.riskControl.apiKeys')} value={value.keys} disabled={value.clear} placeholder={t(value.mode === 'replace' ? 'admin.riskControl.apiKeysPlaceholderReplace' : 'admin.riskControl.apiKeysPlaceholder')} onChange={keys => onChange({ ...value, keys })} />{value.mode === 'replace' && <p role="alert" className="text-xs text-amber-600">{t('admin.riskControl.apiKeysReplaceWarning')}</p>}</>}
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" loading={testing} disabled={!keys.length || value.clear} onClick={() => void test(true)}>{t('common.test')} · {t('admin.riskControl.inputApiKeyCount', { count: keys.length })}</Button><Button size="sm" variant="secondary" loading={testing} disabled={effectiveCount === 0 || value.deletedHashes.length > 0 || value.clear || value.mode === 'replace'} onClick={() => void test(false)}>{t('common.test')} · {t('admin.riskControl.storedApiKeyCount', { count: effectiveCount })}</Button></div>
    {testError && <p role="alert" className="text-xs text-red-600">{t('errors.networkError')}</p>}
    {value.deletedHashes.length > 0 && <p className="text-xs text-amber-600">{t('admin.riskControl.apiKeyPendingDeleteCount', { count: value.deletedHashes.length })}</p>}
    {rows.length > 0 && <div className="space-y-2"><div className="flex items-center justify-between"><h4 className="text-sm font-medium">{t('admin.riskControl.apiKeyHealth')}</h4>{rows.length > 3 && <Button size="sm" variant="ghost" onClick={() => setExpanded(!expanded)}>{t(expanded ? 'admin.riskControl.collapseApiKeyRows' : 'admin.riskControl.expandApiKeyRows')}</Button>}</div>{(expanded ? rows : rows.slice(0, 3)).map(row => <div key={row.key_hash} className="flex flex-wrap items-center justify-between gap-2 rounded surface-inset p-2 text-xs"><div className="min-w-0"><p className="font-mono">{row.masked}</p><p className="surface-muted">{row.status} · {t('admin.riskControl.apiKeyRows', { count: rows.length })} · {row.failure_count} failures</p>{row.last_error && <p className="break-all text-red-600">{row.last_error}</p>}</div><Checkbox label={t('admin.riskControl.deleteApiKey')} checked={value.deletedHashes.includes(row.key_hash)} onChange={checked => onChange({ ...value, mode: checked ? 'append' : value.mode, deletedHashes: checked ? [...value.deletedHashes, row.key_hash] : value.deletedHashes.filter(hash => hash !== row.key_hash) })} /></div>)}</div>}
  </section>
}
