import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/api/client'
import { useAppStore } from '@/stores/app'
import { Button, Checkbox, Input, Textarea } from '@/components/common/primitives'
import { ConfirmDialog, Dialog } from '@/components/common/overlay'
import { errorMessage, reportStepUpError, useStepUp } from '../stepUp'

interface Policy { full_access?: boolean; rules: Array<{ permissions: string[]; group_ids: number[]; all_groups: boolean; include_ungrouped: boolean; account_types: string[]; platforms: string[] }>; global_permissions: string[] }
interface AdminKey { id: string; name: string; description: string; enabled: boolean; expires_at: string | null; allowed_ips: string[]; policy: Policy; revoked_at: string | null; key_prefix: string }
interface Draft { name: string; description: string; enabled: boolean; expires_at: string | null; allowed_ips: string[]; policy: Policy }
const emptyDraft = (): Draft => ({ name: '', description: '', enabled: true, expires_at: null, allowed_ips: [], policy: { rules: [{ permissions: [], group_ids: [], all_groups: false, include_ungrouped: false, account_types: [], platforms: [] }], global_permissions: [] } })
const base = '/admin/settings/admin-api-keys'
export function AdminAccessKeySettings() {
  const { t, i18n } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const client = useQueryClient()
  const stepUp = useStepUp()
  const query = useQuery({ queryKey: ['admin-access-keys'], queryFn: () => apiClient.get<{ items: AdminKey[]; permissions: Array<{ id: string; label: string; scope: string }> }>(base).then(r => r.data) })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editingID, setEditingID] = useState('')
  const [secret, setSecret] = useState('')
  const [fullAccessOpen, setFullAccessOpen] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [fullAccessConfirmed, setFullAccessConfirmed] = useState(false)
  const [expiration, setExpiration] = useState('')
  const [initialExpiration, setInitialExpiration] = useState('')
  const [ips, setIps] = useState('')
  const [policyText, setPolicyText] = useState('')
  const [policyError, setPolicyError] = useState(false)
  const [confirm, setConfirm] = useState<{ kind: 'revoke' | 'delete' | 'rotate'; item: AdminKey } | null>(null)
  useEffect(() => { setFullAccessConfirmed(false); setFullAccessOpen(false); setPhrase(''); setDraft(previous => { if (!previous?.policy.full_access) return previous; const policy = { ...previous.policy, full_access: false }; setPolicyText(JSON.stringify(policy, null, 2)); return { ...previous, policy } }) }, [i18n.language])
  const open = (item?: AdminKey) => {
    setEditingID(item?.id ?? ''); setDraft(item ? structuredClone(item) : emptyDraft()); setSecret(''); setFullAccessConfirmed(false); setPolicyText(JSON.stringify(item?.policy ?? emptyDraft().policy, null, 2)); setPolicyError(false)
    const value = item?.expires_at ? new Date(new Date(item.expires_at).getTime() - new Date(item.expires_at!).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
    setExpiration(value); setInitialExpiration(value); setIps(item?.allowed_ips.join('\n') ?? '')
  }
  const replace = (item: AdminKey) => client.setQueryData<{ items: AdminKey[]; permissions: Array<{ id: string; label: string; scope: string }> }>(['admin-access-keys'], previous => previous ? { ...previous, items: [item, ...previous.items.filter(key => key.id !== item.id)] } : previous)
  const save = useMutation({ mutationFn: () => stepUp.run(async () => {
    if (!draft) throw new Error('missing draft')
    const input: Omit<Draft, 'expires_at'> & { expires_at?: string | null; confirm_full_access: boolean } = { ...structuredClone(draft), confirm_full_access: false }
    input.name = input.name.trim(); input.allowed_ips = ips.split(/[\n,]/).map(value => value.trim()).filter(Boolean)
    input.confirm_full_access = !!input.policy.full_access && fullAccessConfirmed
    if (expiration !== initialExpiration) input.expires_at = expiration ? new Date(expiration).toISOString() : null
    else delete input.expires_at
    if (editingID) { const result = await apiClient.put<AdminKey>(`${base}/${encodeURIComponent(editingID)}`, input).then(r => r.data); replace(result) }
    else { const result = await apiClient.post<{ key: string; item: AdminKey }>(base, input).then(r => r.data); replace(result.item); setSecret(result.key) }
  }), onSuccess: () => { setDraft(null); showToast('success', t('adminAccessKeys.saved')) }, onError: error => { if (!reportStepUpError(error, t, showToast)) showToast('error', errorMessage(error, t('adminAccessKeys.operationFailed'))) } })
  const mutate = useMutation({ mutationFn: ({ kind, item }: { kind: 'revoke' | 'delete' | 'rotate'; item: AdminKey }) => {
    if (kind === 'rotate') return apiClient.post<{ key: string; item: AdminKey }>(`${base}/${encodeURIComponent(item.id)}/rotate`).then(r => r.data)
    return apiClient.delete(`${base}/${encodeURIComponent(item.id)}${kind === 'delete' ? '/record' : ''}`).then(() => null)
  }, onSuccess: (result, variables) => { if (variables.kind === 'rotate' && result) { replace(result.item); setSecret(result.key) } else if (variables.kind === 'revoke') replace({ ...variables.item, enabled: false, revoked_at: new Date().toISOString() }); else client.invalidateQueries({ queryKey: ['admin-access-keys'] }); setConfirm(null) }, onError: error => { if (!reportStepUpError(error, t, showToast)) showToast('error', errorMessage(error, t('adminAccessKeys.operationFailed'))) } })
  return <section className="card workspace-shell space-y-4 p-5" data-testid="admin-access-key-settings"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{t('adminAccessKeys.title')}</h2><Button size="sm" onClick={() => open()}>{t('adminAccessKeys.create')}</Button></div>{secret && <div className="rounded-lg border border-amber-300 bg-amber-50/[0.15] p-4"><p className="text-sm font-medium">{t('adminAccessKeys.secretWarning')}</p><Textarea label={t('adminAccessKeys.secret')} value={secret} readOnly /><Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(secret)}>{t('adminAccessKeys.copied')}</Button></div>}<div className="space-y-2">{(query.data?.items ?? []).map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--surface-edge)] p-3"><div><p className="font-medium">{item.name}</p><p className="text-xs surface-muted">{item.key_prefix} · {item.revoked_at ? t('adminAccessKeys.statusRevoked') : item.enabled ? t('adminAccessKeys.statusEnabled') : t('adminAccessKeys.statusDisabled')}</p></div><div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => open(item)}>{t('common.edit')}</Button><Button size="sm" variant="secondary" disabled={!!item.revoked_at} onClick={() => setConfirm({ kind: 'rotate', item })}>{t('adminAccessKeys.rotate')}</Button><Button size="sm" variant="secondary" disabled={!!item.revoked_at} onClick={() => setConfirm({ kind: 'revoke', item })}>{t('adminAccessKeys.revoke')}</Button><Button size="sm" variant="danger" disabled={!item.revoked_at} onClick={() => setConfirm({ kind: 'delete', item })}>{t('common.delete')}</Button></div></div>)}</div>
    <Dialog open={!!draft} onClose={() => setDraft(null)} title={t(editingID ? 'common.edit' : 'adminAccessKeys.create')} width="wide" footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setDraft(null)}>{t('common.cancel')}</Button><Button disabled={!draft?.name.trim() || policyError || (!!draft.policy.full_access && !fullAccessConfirmed)} loading={save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button></div>}>{draft && <div className="space-y-4"><Input label={t('adminAccessKeys.name')} value={draft.name} onChange={name => setDraft({ ...draft, name })} /><Textarea label={t('adminAccessKeys.description')} value={draft.description} onChange={description => setDraft({ ...draft, description })} /><Input label={t('adminAccessKeys.expiration')} type="datetime-local" value={expiration} onChange={setExpiration} /><Textarea label={t('adminAccessKeys.allowedIps')} value={ips} onChange={setIps} /><Checkbox label={t('adminAccessKeys.enabled')} checked={draft.enabled} onChange={enabled => setDraft({ ...draft, enabled })} /><Checkbox label={t('adminAccessKeys.fullAccessLabel')} checked={!!draft.policy.full_access} onChange={checked => { if (checked) { setFullAccessOpen(true); setPhrase('') } else { const policy = { ...draft.policy, full_access: false }; setDraft({ ...draft, policy }); setPolicyText(JSON.stringify(policy, null, 2)); setFullAccessConfirmed(false) } }} /><Textarea label={t('adminAccessKeys.policy')} value={policyText} error={policyError ? 'Invalid JSON' : ''} onChange={value => { setPolicyText(value); try { setDraft({ ...draft, policy: JSON.parse(value) as Policy }); setPolicyError(false) } catch { setPolicyError(true) } }} rows={10} /></div>}</Dialog>
    <Dialog open={fullAccessOpen} onClose={() => setFullAccessOpen(false)} title={t('adminAccessKeys.fullAccessConfirmTitle')} width="narrow" footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setFullAccessOpen(false)}>{t('adminAccessKeys.cancel')}</Button><Button variant="danger" disabled={phrase !== t('adminAccessKeys.fullAccessPhrase')} onClick={() => { if (!draft) return; const policy = { ...draft.policy, full_access: true }; setDraft({ ...draft, policy }); setPolicyText(JSON.stringify(policy, null, 2)); setFullAccessConfirmed(true); setFullAccessOpen(false) }}>{t('adminAccessKeys.fullAccessConfirmTitle')}</Button></div>}><Input label={t('adminAccessKeys.fullAccessPhrase')} value={phrase} onChange={setPhrase} /></Dialog>
    <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={() => confirm && mutate.mutate({ kind: confirm.kind, item: confirm.item })} title={t(`adminAccessKeys.${confirm?.kind ?? 'revoke'}ConfirmTitle`)} message={confirm?.item.name ?? ''} confirmText={t('common.confirm')} danger loading={mutate.isPending} />{stepUp.dialog}
  </section>
}
