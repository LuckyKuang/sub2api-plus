import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import accountsAPI from '@/api/admin/accounts'
import tlsFingerprintProfileAPI from '@/api/admin/tlsFingerprintProfile'
import type { Account, AccountPlatform, AccountType, AdminGroup, Proxy as AccountProxy } from '@/types'
import { Dialog } from '@/components/common/overlay'
import { Button, Checkbox, Input, Switch, Textarea } from '@/components/common/primitives'
import { ChoiceField, StringMapField } from './formControls'
import { ProviderOAuthSetup } from './ProviderOAuthSetup'
import { useAdminMutation, useAdminQuery } from './hooks'
import { ADMIN_PROVIDERS, assertCredentialOwner, assertSupportGeneration, credentialOwner } from './safety'
import { supportRequestGeneration } from '@/utils/adminSupportContext'

interface AccountDraft {
  id?: number; name: string; platform: AccountPlatform; type: AccountType; credentials: Record<string, unknown>
  secretFields: Record<string, string>; extra: string; proxy_id: string; concurrency: number; priority: number
  rate_multiplier: number; group_ids: number[]; schedulable: boolean; status: 'active' | 'inactive'; notes: string; expectedOwner: string | null
  tlsEnabled: boolean; tlsProfileId: number | null
}
const emptyDraft: AccountDraft = { name: '', platform: 'anthropic', type: 'oauth', credentials: {}, secretFields: {}, extra: '{}', proxy_id: '', concurrency: 1, priority: 0, rate_multiplier: 1, group_ids: [], schedulable: true, status: 'active', notes: '', expectedOwner: null, tlsEnabled: false, tlsProfileId: null }
const isCodexTLSPlatform = (platform: AccountPlatform, type: AccountType) => platform === 'openai' && (type === 'oauth' || type === 'setup-token' || type === 'apikey')
const isTLSFingerprintEligible = (platform: AccountPlatform, type: AccountType) => (platform === 'anthropic' && (type === 'oauth' || type === 'setup-token')) || isCodexTLSPlatform(platform, type)
function withTLSFingerprintExtra(extra: Record<string, unknown>, draft: AccountDraft) {
  if (draft.tlsEnabled) {
    extra.enable_tls_fingerprint = true
    if (draft.tlsProfileId) extra.tls_fingerprint_profile_id = draft.tlsProfileId
    else delete extra.tls_fingerprint_profile_id
  } else if (isCodexTLSPlatform(draft.platform, draft.type)) {
    extra.enable_tls_fingerprint = false
    delete extra.tls_fingerprint_profile_id
  } else {
    delete extra.enable_tls_fingerprint
    delete extra.tls_fingerprint_profile_id
  }
  return extra
}
const secretKeys = new Set(['access_token', 'refresh_token', 'id_token', 'api_key', 'session_key', 'cookie', 'aws_secret_access_key', 'aws_session_token', 'service_account_json', 'service_account', 'private_key'])
const providerOptions = [...ADMIN_PROVIDERS, 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'ollama_cloud']
export type AccountEditorTarget = { mode: 'create' } | { mode: 'edit'; account: Account }

/** Pre-parity create/edit dialog kept until the Vue CreateAccountModal/EditAccountModal ports replace it. */
export default function LegacyAccountEditor({ target, groups, proxies, onClose, onSaved }: {
  target: AccountEditorTarget | null; groups: AdminGroup[]; proxies: AccountProxy[]; onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<AccountDraft | null>(null)
  const [formError, setFormError] = useState('')
  const editorRequest = useRef(0)
  const catalog = groups
  const proxyList = proxies
  const tlsProfiles = useAdminQuery(['admin-account-tls-profiles'], tlsFingerprintProfileAPI.list, !!draft)
  const profiles = Array.isArray(tlsProfiles.data) ? tlsProfiles.data : []
  const profileLoadFailed = tlsProfiles.isError || (tlsProfiles.isSuccess && !Array.isArray(tlsProfiles.data))
  const refresh = onSaved
  const save = useAdminMutation({ mutate: async (value: AccountDraft) => {
    const generation = supportRequestGeneration()
    const credentials = { ...value.credentials }
    for (const [key, secret] of Object.entries(value.secretFields)) if (secret.trim()) credentials[key] = secret.trim()
    if (value.type === 'service_account' && value.secretFields.service_account_json?.trim()) credentials.service_account_json = JSON.parse(value.secretFields.service_account_json)
    const extra = withTLSFingerprintExtra(JSON.parse(value.extra) as Record<string, unknown>, value)
    if (value.id) {
      const current = await accountsAPI.getById(value.id)
      assertSupportGeneration(generation)
      assertCredentialOwner(value.expectedOwner, current, value.type)
      return accountsAPI.update(value.id, { name: value.name, notes: value.notes || null, type: value.type, ...(Object.keys(credentials).length ? { credentials } : {}), extra, proxy_id: value.proxy_id ? Number(value.proxy_id) : null, concurrency: value.concurrency, priority: value.priority, rate_multiplier: value.rate_multiplier, group_ids: value.group_ids, schedulable: value.schedulable, status: value.status })
    }
    return accountsAPI.create({ name: value.name, platform: value.platform, type: value.type, credentials, extra, proxy_id: value.proxy_id ? Number(value.proxy_id) : null, concurrency: value.concurrency, priority: value.priority, rate_multiplier: value.rate_multiplier, group_ids: value.group_ids, notes: value.notes || undefined })
  }, successMessage: t('adminConsole.accountSaved', { defaultValue: 'Account saved' }), onSuccess: () => { setDraft(null); onClose(); void refresh() } })
  const openEditor = (account: Account | null) => {
    const request = ++editorRequest.current
    const generation = supportRequestGeneration()
    setFormError('')
    if (!account) { setDraft({ ...emptyDraft, credentials: {}, secretFields: {} }); return }
    accountsAPI.getById(account.id).then(full => {
      if (request !== editorRequest.current || generation !== supportRequestGeneration()) return
      const credentials = Object.fromEntries(Object.entries(full.credentials ?? {}).filter(([key]) => !secretKeys.has(key)))
      const extra = (full.extra ?? {}) as Record<string, unknown>
      const tlsEnabled = extra.enable_tls_fingerprint === true || (isCodexTLSPlatform(full.platform, full.type) && extra.enable_tls_fingerprint !== false)
      setDraft({ id: full.id, name: full.name, platform: full.platform, type: full.type, credentials, secretFields: {}, extra: JSON.stringify(extra, null, 2), proxy_id: full.proxy_id ? String(full.proxy_id) : '', concurrency: full.concurrency, priority: full.priority, rate_multiplier: full.rate_multiplier ?? 1, group_ids: full.group_ids ?? [], schedulable: full.schedulable, status: full.status === 'error' ? 'inactive' : full.status, notes: full.notes ?? '', expectedOwner: credentialOwner(full), tlsEnabled, tlsProfileId: typeof extra.tls_fingerprint_profile_id === 'number' ? extra.tls_fingerprint_profile_id : null })
    }).catch(err => { if (request === editorRequest.current && generation === supportRequestGeneration()) setFormError(err instanceof Error ? err.message : 'Could not load account') })
  }
  const updateDraft = (patch: Partial<AccountDraft>) => setDraft(current => current ? { ...current, ...patch } : current)
  const changePlatform = (platform: AccountPlatform) => updateDraft({ platform, tlsEnabled: isCodexTLSPlatform(platform, draft?.type ?? 'oauth'), tlsProfileId: null })
  const changeType = (type: AccountType) => updateDraft({ type, tlsEnabled: isCodexTLSPlatform(draft?.platform ?? 'anthropic', type), tlsProfileId: null })
  const updateSecret = (key: string, value: string) => setDraft(current => current ? { ...current, secretFields: { ...current.secretFields, [key]: value } } : current)
  const submit = () => {
    if (!draft) return
    try {
      if (!draft.name.trim()) throw new Error('Name is required')
      if (!draft.id && draft.type !== 'oauth' && draft.type !== 'setup-token' && !Object.keys(draft.credentials).length && !Object.values(draft.secretFields).some(value => value.trim())) throw new Error('Credentials must be provided')
      JSON.parse(draft.extra)
      setFormError('')
      save.mutate(draft)
    } catch (err) { setFormError(err instanceof Error ? err.message : 'Invalid account form') }
  }
  const oauthCredentials = (result: { credentials: Record<string, unknown>; extra?: Record<string, unknown>; type: 'oauth' | 'setup-token' }) => {
    if (!draft) return
    let extra: Record<string, unknown> = {}
    try { extra = JSON.parse(draft.extra) } catch { setFormError('Extra JSON is invalid'); return }
    save.mutate({ ...draft, type: result.type, credentials: result.credentials, extra: JSON.stringify({ ...extra, ...(result.extra ?? {}) }, null, 2) })
  }
  const targetKey = target ? (target.mode === 'edit' ? `edit:${target.account.id}` : 'create') : null
  useEffect(() => {
    if (!target) { editorRequest.current += 1; setDraft(null); return }
    openEditor(target.mode === 'edit' ? target.account : null)
    return () => { editorRequest.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey])
  const closeEditor = () => { setDraft(null); onClose() }
  const oauthCreate = !!draft && !draft.id && (draft.type === 'oauth' || draft.type === 'setup-token')
  return <Dialog open={!!draft} onClose={() => { if (!save.isPending) closeEditor() }} title={draft?.id ? `Edit ${draft.name}` : t('admin.accounts.oauth.zhipu.create', { defaultValue: 'Create account' })} width="extra-wide" footer={<><Button variant="secondary" disabled={save.isPending} onClick={closeEditor}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button>{!oauthCreate && <Button loading={save.isPending} onClick={submit}>{t('adminConsole.saveAccount', { defaultValue: 'Save account' })}</Button>}</>}>
      {draft && <div className="space-y-5"><div className="grid gap-3 sm:grid-cols-2"><Input label={t('common.name', { defaultValue: 'Name' })} required value={draft.name} onChange={name => updateDraft({ name })} />{!draft.id && <ChoiceField label={t('common.platform', { defaultValue: 'Platform' })} value={draft.platform} onChange={value => changePlatform(value as AccountPlatform)} options={providerOptions.map(value => ({ value, label: value }))} />}<ChoiceField label={t('admin.dataManagement.history.columns.type', { defaultValue: 'Type' })} value={draft.type} onChange={value => changeType(value as AccountType)} options={['oauth', 'setup-token', 'apikey', 'upstream', 'bedrock', 'service_account'].map(value => ({ value, label: value }))} disabled={!!draft.id} /><ChoiceField label={t('admin.accounts.columns.proxy', { defaultValue: 'Proxy' })} value={draft.proxy_id} onChange={proxy_id => updateDraft({ proxy_id })} options={proxyList.map(proxy => ({ value: proxy.id, label: proxy.name }))} /><Input label={t('admin.users.form.concurrencyLabel', { defaultValue: 'Concurrency' })} type="number" min={0} value={draft.concurrency} onChange={value => updateDraft({ concurrency: Number(value) })} /><Input label={t('admin.groups.columns.priority', { defaultValue: 'Priority' })} type="number" value={draft.priority} onChange={value => updateDraft({ priority: Number(value) })} /><Input label={t('adminConsole.rateMultiplier', { defaultValue: 'Rate multiplier' })} type="number" min={0} step="0.1" value={draft.rate_multiplier} onChange={value => updateDraft({ rate_multiplier: Number(value) })} /><div className="flex items-center gap-2"><Switch label={t('admin.accounts.schedulable', { defaultValue: 'Schedulable' })} checked={draft.schedulable} onChange={schedulable => updateDraft({ schedulable })} />{t('admin.accounts.schedulable', { defaultValue: 'Schedulable' })}</div>{draft.id && <div className="flex items-center gap-2"><Switch label={t('common.active', { defaultValue: 'Active' })} checked={draft.status === 'active'} onChange={value => updateDraft({ status: value ? 'active' : 'inactive' })} />{t('common.active', { defaultValue: 'Active' })}</div>}</div>
        {isTLSFingerprintEligible(draft.platform, draft.type) && <fieldset className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><legend className="input-label">{t('adminConsole.tlsFingerprint', { defaultValue: 'TLS fingerprint' })}</legend>
          {profileLoadFailed && <p role="alert" className="text-red-600">{t('admin.tlsFingerprintProfiles.loadFailed')}</p>}<div className="flex items-center gap-2"><Switch label={t('adminConsole.enableTlsFingerprint', { defaultValue: 'Enable TLS fingerprint' })} checked={draft.tlsEnabled} onChange={tlsEnabled => updateDraft({ tlsEnabled, tlsProfileId: null })} disabled={save.readOnly} />{t('adminConsole.enableTlsFingerprint', { defaultValue: 'Enable TLS fingerprint' })}</div><ChoiceField label={t('adminConsole.tlsFingerprintProfile', { defaultValue: 'TLS fingerprint profile' })} value={draft.tlsProfileId ?? ''} onChange={value => updateDraft({ tlsProfileId: value ? Number(value) : null })} options={[{ value: '', label: isCodexTLSPlatform(draft.platform, draft.type) ? t('adminConsole.officialCodexCliProfile', { defaultValue: 'Official Codex CLI profile' }) : t('adminConsole.defaultProfile', { defaultValue: 'Default profile' }) }, ...(draft.platform === 'anthropic' && profiles.length ? [{ value: -1, label: t('adminConsole.randomAnthropicProfile', { defaultValue: 'Random Anthropic profile' }) }] : []), ...profiles.map(profile => ({ value: profile.id, label: profile.name }))]} disabled={!draft.tlsEnabled || save.readOnly} /><p className="text-xs surface-muted">{t('adminConsole.onlyAnthropicOauthSetupTokenAndOpenai', { defaultValue: 'Only Anthropic OAuth/setup-token and OpenAI OAuth/setup-token/API-key accounts can send a custom ClientHello. Random profiles are Anthropic-only.' })}</p></fieldset>}
        {oauthCreate ? <ProviderOAuthSetup platform={draft.platform} type={draft.type === 'setup-token' ? 'setup-token' : 'oauth'} proxyId={draft.proxy_id ? Number(draft.proxy_id) : null} accountInput={{ name: draft.name, concurrency: draft.concurrency, priority: draft.priority, group_ids: draft.group_ids }} onCredentials={oauthCredentials} onCompleted={() => { closeEditor(); void refresh() }} /> : <CredentialFields draft={draft} update={updateDraft} updateSecret={updateSecret} />}
        <Textarea label={t('adminConsole.extraJsonAdvanced', { defaultValue: 'Extra JSON (advanced)' })} value={draft.extra} onChange={extra => updateDraft({ extra })} rows={5} hint={t('adminConsole.unknownExtraFieldsArePreservedOauthReauthorization', { defaultValue: 'Unknown extra fields are preserved. OAuth reauthorization uses the merge endpoint and never clears them.' })} />
        <Textarea label={t('admin.users.notes', { defaultValue: 'Notes' })} value={draft.notes} onChange={notes => updateDraft({ notes })} rows={2} />
        <fieldset><legend className="input-label mb-2">{t('adminConsole.groups', { defaultValue: 'Groups' })}</legend><div className="grid gap-2 sm:grid-cols-3">{catalog.map(group => <Checkbox key={group.id} label={group.name} checked={draft.group_ids.includes(group.id)} onChange={checked => updateDraft({ group_ids: checked ? [...draft.group_ids, group.id] : draft.group_ids.filter(id => id !== group.id) })} />)}</div></fieldset>
        {formError && <p role="alert" className="text-red-600">{formError}</p>}
        {save.error && <p role="alert" className="text-red-600">{save.error.message}</p>}
      </div>}
    </Dialog>
}

function CredentialFields({ draft, update, updateSecret }: { draft: AccountDraft; update: (patch: Partial<AccountDraft>) => void; updateSecret: (key: string, value: string) => void }) {
  const { t } = useTranslation()
  if (draft.type === 'apikey' || draft.type === 'upstream') return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('adminConsole.apiCredentials', { defaultValue: 'API credentials' })}</h3><Input label={t('admin.plugins.roleAccountTypes.apikey', { defaultValue: 'API key' })} type="password" autoComplete="new-password" value={draft.secretFields.api_key ?? ''} onChange={value => updateSecret('api_key', value)} hint={draft.id ? 'Leave blank to keep the stored key.' : undefined} /><Input label={t('adminConsole.baseUrl', { defaultValue: 'Base URL' })} value={typeof draft.credentials.base_url === 'string' ? draft.credentials.base_url : ''} onChange={base_url => update({ credentials: { ...draft.credentials, base_url } })} /><StringMapField label={t('inspection.mapping', { defaultValue: 'Model mapping' })} value={draft.credentials.model_mapping as Record<string, string> | undefined} onChange={model_mapping => update({ credentials: { ...draft.credentials, model_mapping } })} /></section>
  if (draft.type === 'bedrock') return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('adminConsole.awsBedrockCredentials', { defaultValue: 'AWS Bedrock credentials' })}</h3><Input label={t('adminConsole.awsAccessKeyId', { defaultValue: 'AWS access key ID' })} value={draft.secretFields.aws_access_key_id ?? ''} onChange={value => updateSecret('aws_access_key_id', value)} /><Input label={t('adminConsole.awsSecretAccessKey', { defaultValue: 'AWS secret access key' })} type="password" autoComplete="new-password" value={draft.secretFields.aws_secret_access_key ?? ''} onChange={value => updateSecret('aws_secret_access_key', value)} /><Input label={t('adminConsole.awsSessionToken', { defaultValue: 'AWS session token' })} type="password" autoComplete="new-password" value={draft.secretFields.aws_session_token ?? ''} onChange={value => updateSecret('aws_session_token', value)} /><Input label={t('adminConsole.awsRegion', { defaultValue: 'AWS region' })} value={typeof draft.credentials.region === 'string' ? draft.credentials.region : ''} onChange={region => update({ credentials: { ...draft.credentials, region } })} /></section>
  if (draft.type === 'service_account') return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('admin.plugins.roleAccountTypes.service_account', { defaultValue: 'Service account' })}</h3><Textarea label={t('adminConsole.serviceAccountJson', { defaultValue: 'Service account JSON' })} value={draft.secretFields.service_account_json ?? ''} onChange={value => updateSecret('service_account_json', value)} rows={8} spellCheck={false} hint={draft.id ? 'Leave blank to keep the stored service account.' : undefined} /></section>
  return <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4"><h3 className="text-sm font-semibold">{t('codexCli.account.authTitle', { defaultValue: 'OAuth credentials' })}</h3><p className="text-sm surface-muted">{t('adminConsole.storedOauthSecretsAreNeverReturnedTo', { defaultValue: 'Stored OAuth secrets are never returned to the editor. Use Reauthorize to rotate credentials for this exact account owner.' })}</p></section>
}
