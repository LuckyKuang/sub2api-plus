import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import tlsFingerprintProfileAPI, { type CreateProfileRequest, type TLSFingerprintProfile } from '@/api/admin/tlsFingerprintProfile'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Button, Input, Switch, Textarea } from '@/components/common/primitives'
import { DataTable, Panel, StatusBadge } from './AdminUI'
import { SectionTitle } from './formControls'
import { useAdminMutation, useAdminQuery } from './hooks'

const numericKeys = ['cipher_suites', 'curves', 'point_formats', 'signature_algorithms', 'supported_versions', 'key_share_groups', 'psk_modes', 'extensions'] as const
type NumericKey = typeof numericKeys[number]
type FormState = Omit<CreateProfileRequest, typeof numericKeys[number] | 'alpn_protocols'> & Partial<Record<NumericKey, number[] | string>> & { alpn_protocols?: string[] | string }
const emptyForm = (): FormState => ({ name: '', description: null, enable_grease: false, cipher_suites: [], curves: [], point_formats: [], signature_algorithms: [], alpn_protocols: [], supported_versions: [], key_share_groups: [], psk_modes: [], extensions: [] })

function numericText(values: number[] | string | undefined, hex: boolean) {
  if (typeof values === 'string') return values
  return (values ?? []).map(value => hex ? `0x${value.toString(16).padStart(4, '0')}` : String(value)).join(', ')
}
function parseNumbers(text: string) {
  return text.split(/[,\s]+/).map(value => value.trim()).filter(Boolean).map(value => /^0x/i.test(value) ? Number.parseInt(value.slice(2), 16) : Number(value)).filter(value => Number.isSafeInteger(value) && value >= 0)
}
function formFromProfile(profile: TLSFingerprintProfile): FormState {
  return { ...profile }
}

/** Matches the legacy tool's flat tls-fingerprint-web YAML subset without adding a runtime YAML dependency. */
export function parseTlsFingerprintYaml(text: string): Partial<FormState> | null {
  const result: Partial<FormState> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^(\w+):\s*(.+)$/.exec(trimmed)
    if (!match) continue
    const [, key, raw] = match
    const value = raw.trim()
    if (key === 'name') { const name = value.replace(/^["']|["']$/g, ''); if (name) result.name = name }
    else if (key === 'enable_grease') result.enable_grease = value === 'true'
    else if (key === 'alpn_protocols') {
      const array = /^\[(.*)\]$/.exec(value)
      if (array) result.alpn_protocols = array[1].split(',').map(item => item.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
    } else if ((numericKeys as readonly string[]).includes(key)) {
      const array = /^\[(.*)\]$/.exec(value)
      if (array) result[key as NumericKey] = parseNumbers(array[1])
    }
  }
  return result.name ? result : null
}

export default function TLSFingerprintProfilesPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<TLSFingerprintProfile | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [showForm, setShowForm] = useState(false)
  const [yaml, setYaml] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<TLSFingerprintProfile | null>(null)
  const profiles = useAdminQuery(['admin-tls-fingerprint-profiles'], tlsFingerprintProfileAPI.list, open)
  const save = useAdminMutation({ mutate: (value: CreateProfileRequest) => editing ? tlsFingerprintProfileAPI.update(editing.id, value) : tlsFingerprintProfileAPI.create(value), successMessage: t('adminConsole.tlsFingerprintProfileSaved', { defaultValue: 'TLS fingerprint profile saved' }), onSuccess: () => { setShowForm(false); setEditing(null); setError('') } })
  const remove = useAdminMutation({ mutate: (id: number) => tlsFingerprintProfileAPI.delete(id), successMessage: t('adminConsole.tlsFingerprintProfileDeleted', { defaultValue: 'TLS fingerprint profile deleted' }), onSuccess: () => setDeleting(null) })
  useEffect(() => { if (!open) { setShowForm(false); setEditing(null); setDeleting(null); setError(''); setYaml('') } }, [open])
  const start = (profile: TLSFingerprintProfile | null) => { setEditing(profile); setForm(profile ? formFromProfile(profile) : emptyForm()); setYaml(''); setError(''); setShowForm(true) }
  const update = (patch: Partial<FormState>) => setForm(current => ({ ...current, ...patch }))
  const submit = () => {
    if (!form.name?.trim()) { setError('Profile name is required'); return }
    const payload: CreateProfileRequest = {
      ...form,
      name: form.name.trim(), description: form.description?.trim() || null, enable_grease: !!form.enable_grease,
      cipher_suites: parseNumbers(String(form.cipher_suites ?? '')), curves: parseNumbers(String(form.curves ?? '')),
      point_formats: parseNumbers(String(form.point_formats ?? '')), signature_algorithms: parseNumbers(String(form.signature_algorithms ?? '')),
      supported_versions: parseNumbers(String(form.supported_versions ?? '')), key_share_groups: parseNumbers(String(form.key_share_groups ?? '')),
      psk_modes: parseNumbers(String(form.psk_modes ?? '')), extensions: parseNumbers(String(form.extensions ?? '')),
      alpn_protocols: Array.isArray(form.alpn_protocols) ? form.alpn_protocols : String(form.alpn_protocols ?? '').split(',').map(value => value.trim()).filter(Boolean),
    }
    setError(''); save.mutate(payload)
  }
  return <>
    <Dialog open={open} onClose={onClose} title={t('adminConsole.tlsFingerprintProfiles', { defaultValue: 'TLS fingerprint profiles' })} width="extra-wide">
      <div className="space-y-4">
        <Panel title={t('adminConsole.profiles', { defaultValue: 'Profiles' })} actions={<Button disabled={save.readOnly} onClick={() => start(null)}>{t('adminConsole.createProfile', { defaultValue: 'Create profile' })}</Button>}>
          <DataTable rows={profiles.data ?? []} loading={profiles.isLoading} columns={[
            { key: 'name', header: t('common.name', { defaultValue: 'Name' }), render: row => row.name }, { key: 'description', header: t('admin.users.attributes.fieldDescription', { defaultValue: 'Description' }), render: row => row.description || '—' },
            { key: 'grease', header: 'GREASE', render: row => <StatusBadge status={row.enable_grease ? 'active' : 'inactive'} /> },
            { key: 'alpn', header: 'ALPN', render: row => row.alpn_protocols?.join(', ') || '—' },
            { key: 'actions', header: '', render: row => <div className="flex gap-1"><Button size="sm" variant="secondary" disabled={save.readOnly} onClick={() => start(row)}>{t('common.edit', { defaultValue: 'Edit' })}</Button><Button size="sm" variant="ghost" disabled={save.readOnly} onClick={() => setDeleting(row)}>{t('common.delete', { defaultValue: 'Delete' })}</Button></div> },
          ]} />
          {profiles.error && <p role="alert" className="text-red-600">{profiles.error.message}</p>}
        </Panel>
        {showForm && <Panel title={editing ? `Edit ${editing.name}` : t('adminConsole.createTlsFingerprintProfile', { defaultValue: 'Create TLS fingerprint profile' })}>
          <div className="space-y-4">
            <SectionTitle title={t('adminConsole.profileDetails', { defaultValue: 'Profile details' })} description="Profiles are global TLS fingerprints. Preserve all arrays exactly; empty arrays are explicit values." />
            <div className="grid gap-3 md:grid-cols-2"><Input label={t('common.name', { defaultValue: 'Name' })} required value={form.name} onChange={name => update({ name })} disabled={save.readOnly} /><Input label={t('admin.users.attributes.fieldDescription', { defaultValue: 'Description' })} value={form.description ?? ''} onChange={description => update({ description })} disabled={save.readOnly} /></div>
            <div className="flex items-center gap-2"><Switch label={t('admin.tlsFingerprintProfiles.form.enableGrease', { defaultValue: 'Enable GREASE' })} checked={!!form.enable_grease} onChange={enable_grease => update({ enable_grease })} disabled={save.readOnly} />{t('admin.tlsFingerprintProfiles.form.enableGrease', { defaultValue: 'Enable GREASE' })}</div>
            <Textarea label="tls-fingerprint-web YAML" value={yaml} onChange={setYaml} rows={5} spellCheck={false} disabled={save.readOnly} hint={t('adminConsole.pasteTheGeneratedFlatYamlThenParse', { defaultValue: 'Paste the generated flat YAML, then parse it into the fields below.' })} />
            <Button variant="secondary" disabled={save.readOnly || !yaml.trim()} onClick={() => { const parsed = parseTlsFingerprintYaml(yaml); if (!parsed) setError('YAML must contain a profile name'); else { update(parsed); setError('') } }}>{t('admin.tlsFingerprintProfiles.form.parseYaml', { defaultValue: 'Parse YAML' })}</Button>
            <div className="grid gap-3 md:grid-cols-2">{numericKeys.map(key => <Input key={key} label={key.replaceAll('_', ' ')} value={numericText(form[key], ['cipher_suites', 'signature_algorithms', 'supported_versions', 'extensions'].includes(key))} onChange={value => update({ [key]: value })} disabled={save.readOnly} hint={t('adminConsole.commaSeparatedDecimalOr0xHexadecimalIntegers', { defaultValue: 'Comma-separated decimal or 0x hexadecimal integers.' })} />)}<Input label={t('adminConsole.alpnProtocols', { defaultValue: 'ALPN protocols' })} value={String(form.alpn_protocols ?? '')} onChange={value => update({ alpn_protocols: value })} disabled={save.readOnly} hint={t('adminConsole.commaSeparatedProtocolNames', { defaultValue: 'Comma-separated protocol names.' })} /></div>
            {error && <p role="alert" className="text-red-600">{error}</p>}{save.error && <p role="alert" className="text-red-600">{save.error.message}</p>}
            <div className="flex justify-end gap-2"><Button variant="secondary" disabled={save.isPending} onClick={() => setShowForm(false)}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button><Button loading={save.isPending} disabled={save.readOnly} onClick={submit}>{t('adminConsole.saveProfile', { defaultValue: 'Save profile' })}</Button></div>
          </div>
        </Panel>}
      </div>
    </Dialog>
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={t('adminConsole.deleteTlsFingerprintProfile', { defaultValue: 'Delete TLS fingerprint profile' })} message={`Delete ${deleting?.name ?? 'profile'}? Accounts or proxies using it may be affected.`} danger confirmText="Delete" loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting.id)} />
  </>
}
