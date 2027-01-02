import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import accountsAPI from '@/api/admin/accounts'
import { Dialog } from '@/components/common/overlay'
import { Button, Checkbox, Input, Textarea } from '@/components/common/primitives'
import { ChoiceField, NumberField, SectionTitle } from './formControls'
import { JsonBlock, useAdminMutation, useAssistance } from './hooks'

type ImportKind = 'session' | 'agent_identity' | 'pat' | 'mobile_rt'
const mobileClientId = 'app_LlGpXReQgckcGGUo2JrYvtJK'
const defined = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== ''))

export function isAgentIdentityImportContent(content: string): boolean {
  const check = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.length > 0 && value.every(check)
    if (!value || typeof value !== 'object') return false
    const record = value as Record<string, unknown>
    const mode = record.auth_mode ?? record.authMode
    const identity = record.agent_identity ?? record.agentIdentity
    return (typeof mode === 'string' && mode.toLowerCase() === 'agentidentity') || (!!identity && typeof identity === 'object')
  }
  try { return check(JSON.parse(content)) } catch {
    const lines = content.split('\n').map(line => line.trim()).filter(Boolean)
    if (!lines.length) return false
    try { return lines.every(line => check(JSON.parse(line))) } catch { return false }
  }
}

function openAICredentials(token: Record<string, unknown>, clientId?: string) {
  return defined({ access_token: token.access_token, expires_at: token.expires_at, refresh_token: token.refresh_token, id_token: token.id_token, email: token.email, chatgpt_account_id: token.chatgpt_account_id, chatgpt_user_id: token.chatgpt_user_id, organization_id: token.organization_id, plan_type: token.plan_type, subscription_expires_at: token.subscription_expires_at, client_id: clientId ?? token.client_id })
}

export default function CodexImportDialog({ open, onClose, onImported, groups, proxies }: {
  open: boolean; onClose: () => void; onImported: () => void
  groups: Array<{ id: number; name: string }>; proxies: Array<{ id: number; name: string }>
}) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const [kind, setKind] = useState<ImportKind>('session')
  const [content, setContent] = useState('')
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [groupIds, setGroupIds] = useState<number[]>([])
  const [proxyId, setProxyId] = useState<number | null>(null)
  const [concurrency, setConcurrency] = useState(1)
  const [priority, setPriority] = useState(0)
  const [rateMultiplier, setRateMultiplier] = useState(1)
  const [extra, setExtra] = useState('{}')
  const [updateExisting, setUpdateExisting] = useState(true)
  const [result, setResult] = useState<unknown>(null)
  const [error, setError] = useState('')
  useEffect(() => { if (!open) { setContent(''); setResult(null); setError(''); setExtra('{}') } }, [open])
  const common = () => ({ name: name.trim() || undefined, notes: notes.trim() || null, group_ids: groupIds, proxy_id: proxyId, concurrency, priority, rate_multiplier: rateMultiplier, extra: JSON.parse(extra) as Record<string, unknown> })
  const importSession = useAdminMutation({ mutate: (input: string) => accountsAPI.importCodexSession({ ...common(), content: input, update_existing: updateExisting }), successMessage: t('adminConsole.codexSessionImportCompleted', { defaultValue: 'Codex session import completed' }), onSuccess: value => { setResult(value); if (value.created + value.updated > 0) onImported() } })
  const createPat = useAdminMutation({ mutate: (token: string) => accountsAPI.createOpenAICodexPAT({ ...common(), access_token: token }), successMessage: t('adminConsole.codexPatAccountCreated', { defaultValue: 'Codex PAT account created' }), onSuccess: () => { setResult({ created: 1, failed: 0 }); setContent(''); onImported() } })
  const importRt = useAdminMutation({ mutate: async (tokens: string[]) => {
    const items: Array<{ index: number; success: boolean; error?: string }> = []
    for (const [index, token] of tokens.entries()) {
      try {
        const info = await accountsAPI.refreshOpenAIToken(token, proxyId, '/admin/openai/refresh-token', mobileClientId)
        const baseName = name.trim() || (typeof info.email === 'string' && info.email) || 'OpenAI OAuth Account'
        await accountsAPI.create({ ...common(), name: tokens.length > 1 ? `${baseName} #${index + 1}` : baseName, platform: 'openai', type: 'oauth', credentials: openAICredentials(info, mobileClientId) })
        items.push({ index: index + 1, success: true })
      } catch (err) { items.push({ index: index + 1, success: false, error: err instanceof Error ? err.message : 'Import failed' }) }
    }
    return { total: tokens.length, success: items.filter(item => item.success).length, failed: items.filter(item => !item.success).length, items }
  }, successMessage: t('adminConsole.mobileRefreshTokenImportCompleted', { defaultValue: 'Mobile refresh-token import completed' }), onSuccess: value => { setResult(value); if (value.success > 0) onImported() } })
  const pending = importSession.isPending || createPat.isPending || importRt.isPending
  const submit = () => {
    setError(''); setResult(null)
    try {
      const parsedExtra = JSON.parse(extra)
      if (!parsedExtra || typeof parsedExtra !== 'object' || Array.isArray(parsedExtra)) throw new Error('Extra must be a JSON object')
      if (kind === 'mobile_rt') {
        const tokens = content.split('\n').map(value => value.trim()).filter(Boolean)
        if (!tokens.length) throw new Error('Enter at least one mobile refresh token')
        importRt.mutate(tokens); return
      }
      if (!content.trim()) throw new Error('Authorization material is required')
      if (kind === 'agent_identity' && !isAgentIdentityImportContent(content.trim())) throw new Error('Use a Codex auth.json with auth_mode=agentIdentity.')
      if (kind === 'session') importSession.mutate(content.trim())
      else createPat.mutate(content.trim())
    } catch (err) { setError(err instanceof Error ? err.message : 'Invalid import form') }
  }
  const labels: Array<{ value: ImportKind; label: string }> = [{ value: 'session', label: t('adminConsole.codexSession', { defaultValue: 'Codex session' }) }, { value: 'agent_identity', label: t('adminConsole.agentIdentity', { defaultValue: 'Agent identity' }) }, { value: 'pat', label: t('admin.accounts.oauth.openai.codexPatInputLabel', { defaultValue: 'Codex PAT' }) }, { value: 'mobile_rt', label: t('adminConsole.mobileRt', { defaultValue: 'Mobile RT' }) }]
  return <Dialog open={open} onClose={() => { if (!pending) onClose() }} title={t('adminConsole.advancedOpenaiCodexImports', { defaultValue: 'Advanced OpenAI Codex imports' })} width="extra-wide" footer={<><Button variant="secondary" disabled={pending} onClick={onClose}>{t('common.close', { defaultValue: 'Close' })}</Button><Button loading={pending} disabled={readOnly} onClick={submit}>{t('common.import', { defaultValue: 'Import' })}</Button></>}>
    <div className="space-y-5">
      <ChoiceField label={t('adminConsole.importMethod', { defaultValue: 'Import method' })} value={kind} onChange={value => { setKind(value as ImportKind); setContent(''); setResult(null); setError('') }} options={labels} disabled={pending || readOnly} />
      <section className="modal-section"><SectionTitle title={t('adminConsole.accountSettings', { defaultValue: 'Account settings' })} /><div className="grid gap-3 md:grid-cols-2"><Input label={t('common.name', { defaultValue: 'Name' })} value={name} onChange={setName} disabled={readOnly || pending} /><Input label={t('admin.users.notes', { defaultValue: 'Notes' })} value={notes} onChange={setNotes} disabled={readOnly || pending} /><ChoiceField label={t('admin.accounts.columns.proxy', { defaultValue: 'Proxy' })} value={proxyId ?? ''} onChange={value => setProxyId(value ? Number(value) : null)} options={proxies.map(proxy => ({ value: proxy.id, label: proxy.name }))} disabled={readOnly || pending} /><NumberField label={t('admin.users.form.concurrencyLabel', { defaultValue: 'Concurrency' })} value={concurrency} min={1} onChange={value => setConcurrency(value ?? 1)} disabled={readOnly || pending} /><NumberField label={t('admin.groups.columns.priority', { defaultValue: 'Priority' })} value={priority} onChange={value => setPriority(value ?? 0)} disabled={readOnly || pending} /><NumberField label={t('adminConsole.rateMultiplier', { defaultValue: 'Rate multiplier' })} value={rateMultiplier} min={0} step="0.1" onChange={value => setRateMultiplier(value ?? 1)} disabled={readOnly || pending} /></div><fieldset><legend className="input-label mb-2">{t('adminConsole.groups', { defaultValue: 'Groups' })}</legend><div className="grid gap-2 sm:grid-cols-3">{groups.map(group => <Checkbox key={group.id} label={group.name} checked={groupIds.includes(group.id)} disabled={readOnly || pending} onChange={checked => setGroupIds(current => checked ? [...current, group.id] : current.filter(id => id !== group.id))} />)}</div></fieldset></section>
      <section className="modal-section"><SectionTitle title={t('adminConsole.authorizationMaterial', { defaultValue: 'Authorization material' })} description={kind === 'agent_identity' ? t('adminConsole.agentIdentitySignsEachUpstreamRequestDynamically', { defaultValue: 'Agent Identity signs each upstream request dynamically. OAuth access and refresh tokens are not stored.' }) : kind === 'mobile_rt' ? 'One mobile refresh token per line. Partial successes are reported per token.' : 'Authorization material is sent only to the import endpoint and is cleared when this dialog closes.'} />
        <Textarea label={kind === 'pat' ? t('adminConsole.personalAccessToken', { defaultValue: 'Personal access token' }) : kind === 'mobile_rt' ? 'Mobile refresh tokens' : kind === 'agent_identity' ? 'Agent Identity auth.json' : 'Codex auth.json session'} value={content} onChange={setContent} rows={8} spellCheck={false} disabled={readOnly || pending} />
        {kind === 'session' && <div className="flex items-center gap-2"><Checkbox label={t('adminConsole.updateExistingAccounts', { defaultValue: 'Update existing accounts' })} checked={updateExisting} onChange={setUpdateExisting} disabled={readOnly || pending} />{t('adminConsole.updateExistingAccounts', { defaultValue: 'Update existing accounts' })}</div>}
        <Textarea label={t('adminConsole.extraJson', { defaultValue: 'Extra JSON' })} value={extra} onChange={setExtra} rows={4} spellCheck={false} disabled={readOnly || pending} hint={t('adminConsole.unknownExtraFieldsArePreservedByThe', { defaultValue: 'Unknown extra fields are preserved by the backend import contract.' })} />
      </section>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {(importSession.error || createPat.error || importRt.error) && <p role="alert" className="text-red-600">{(importSession.error || createPat.error || importRt.error)?.message}</p>}
      {result != null && <section className="modal-section"><h3 className="modal-section-title">{t('adminConsole.importResult', { defaultValue: 'Import result' })}</h3><JsonBlock value={result} /></section>}
    </div>
  </Dialog>
}
