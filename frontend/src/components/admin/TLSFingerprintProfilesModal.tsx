/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { TLSFingerprintProfile } from '@/api/admin/tlsFingerprintProfile'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Toggle } from '@/components/common/Toggle'
import { ConfirmDialog } from '@/components/common/overlay'

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface FieldInputs {
  cipher_suites: string
  curves: string
  point_formats: string
  signature_algorithms: string
  alpn_protocols: string
  supported_versions: string
  key_share_groups: string
  psk_modes: string
  extensions: string
}

interface ProfileForm {
  name: string
  description: string | null
  enable_grease: boolean
}

function emptyFieldInputs(): FieldInputs {
  return {
    cipher_suites: '',
    curves: '',
    point_formats: '',
    signature_algorithms: '',
    alpn_protocols: '',
    supported_versions: '',
    key_share_groups: '',
    psk_modes: '',
    extensions: ''
  }
}

function emptyProfileForm(): ProfileForm {
  return { name: '', description: null, enable_grease: false }
}

// Parse a comma-separated string of numbers supporting both hex (0x...) and decimal
function parseNumericArray(input: string): number[] {
  if (!input.trim()) return []
  return input
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
    .map(s => s.startsWith('0x') || s.startsWith('0X') ? parseInt(s, 16) : parseInt(s, 10))
    .filter(n => !isNaN(n))
}

// Parse a comma-separated string of string values
function parseStringArray(input: string): string[] {
  if (!input.trim()) return []
  return input
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
}

// Format a number as hex with 0x prefix and 4-digit padding
function formatHex(n: number): string { return '0x' + n.toString(16).padStart(4, '0') }

// Format numeric arrays for display in textarea (null-safe)
function formatNumericArray(arr: number[] | null | undefined): string { return (arr ?? []).map(formatHex).join(', ') }

// For point_formats and psk_modes (uint8), show as plain numbers (null-safe)
function formatPlainNumericArray(arr: number[] | null | undefined): string { return (arr ?? []).join(', ') }

export default function TLSFingerprintProfilesModal(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  const [profiles, setProfiles] = useState<TLSFingerprintProfile[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [editingProfile, setEditingProfile] = useState<TLSFingerprintProfile | null>(null)
  const [deletingProfile, setDeletingProfile] = useState<TLSFingerprintProfile | null>(null)
  const [yamlInput, setYamlInput] = useState('')
  const yamlInputRef = useRef(yamlInput)
  yamlInputRef.current = yamlInput
  const loadGeneration = useRef(0)

  // Raw string inputs for array fields
  const [fieldInputs, setFieldInputs] = useState<FieldInputs>(emptyFieldInputs)

  const [form, setForm] = useState<ProfileForm>(emptyProfileForm)

  const loadProfiles = async () => {
    const generation = ++loadGeneration.current
    setLoading(true)
    try {
      const result = await adminAPI.tlsFingerprintProfiles.list()
      if (generation !== loadGeneration.current) return
      setProfiles(result)
    } catch (error) {
      if (generation !== loadGeneration.current) return
      useAppStore.getState().showError(tRef.current('admin.tlsFingerprintProfiles.loadFailed'))
      console.error('Error loading TLS fingerprint profiles:', error)
    } finally {
      if (generation === loadGeneration.current) setLoading(false)
    }
  }

  // Load profiles when dialog opens
  useEffect(() => {
    if (props.show) {
      void loadProfiles()
    } else {
      loadGeneration.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const resetForm = () => {
    setForm(emptyProfileForm())
    setFieldInputs(emptyFieldInputs())
    setYamlInput('')
  }

  /**
   * Parse YAML output from tls-fingerprint-web and fill form fields.
   * Expected format:
   *   # comment lines
   *   profile_key:
   *     name: "Profile Name"
   *     enable_grease: false
   *     cipher_suites: [4866, 4867, ...]
   *     alpn_protocols: ["h2", "http/1.1"]
   *     ...
   */
  const parseYamlInput = () => {
    const text = yamlInputRef.current.trim()
    if (!text) return

    // Simple YAML parser for flat key-value structure
    // Extracts "key: value" lines, handling arrays like [1, 2, 3] and ["h2", "http/1.1"]
    const lines = text.split('\n')

    let foundName = false
    const formPatch: Partial<ProfileForm> = {}
    const fieldPatch: Partial<FieldInputs> = {}

    for (const line of lines) {
      const trimmed = line.trim()
      // Skip comments and empty lines
      if (!trimmed || trimmed.startsWith('#')) continue

      // Match "key: value" pattern (must have at least 2 leading spaces to be a property)
      const match = trimmed.match(/^(\w+):\s*(.+)$/)
      if (!match) continue

      const [, key, rawValue] = match
      const value = rawValue.trim()

      switch (key) {
        case 'name': {
          // Remove surrounding quotes
          const unquoted = value.replace(/^["']|["']$/g, '')
          if (unquoted) {
            formPatch.name = unquoted
            foundName = true
          }
          break
        }
        case 'enable_grease':
          formPatch.enable_grease = value === 'true'
          break
        case 'cipher_suites':
        case 'curves':
        case 'point_formats':
        case 'signature_algorithms':
        case 'supported_versions':
        case 'key_share_groups':
        case 'psk_modes':
        case 'extensions': {
          // Parse YAML array: [1, 2, 3] — values are decimal integers from tls-fingerprint-web
          const arrMatch = value.match(/^\[(.*)?\]$/)
          if (arrMatch) {
            const inner = arrMatch[1] || ''
            fieldPatch[key as keyof FieldInputs] = inner
              .split(',')
              .map(s => s.trim())
              .filter(s => s.length > 0)
              .join(', ')
          }
          break
        }
        case 'alpn_protocols': {
          // Parse string array: ["h2", "http/1.1"]
          const arrMatch = value.match(/^\[(.*)?\]$/)
          if (arrMatch) {
            const inner = arrMatch[1] || ''
            fieldPatch.alpn_protocols = inner
              .split(',')
              .map(s => s.trim().replace(/^["']|["']$/g, ''))
              .filter(s => s.length > 0)
              .join(', ')
          }
          break
        }
      }
    }

    if (Object.keys(formPatch).length > 0) setForm(current => ({ ...current, ...formPatch }))
    if (Object.keys(fieldPatch).length > 0) setFieldInputs(current => ({ ...current, ...fieldPatch }))

    if (foundName) {
      useAppStore.getState().showSuccess(tRef.current('admin.tlsFingerprintProfiles.form.yamlParsed'))
    } else {
      useAppStore.getState().showError(tRef.current('admin.tlsFingerprintProfiles.form.yamlParseFailed'))
    }
  }
  const parseYamlInputRef = useRef(parseYamlInput)
  parseYamlInputRef.current = parseYamlInput

  // Auto-parse on paste event
  const handleYamlPaste = () => {
    // Delay to ensure the pasted value has updated the input state
    setTimeout(() => parseYamlInputRef.current(), 50)
  }

  const closeFormModal = () => {
    setShowCreateModal(false)
    setShowEditModal(false)
    setEditingProfile(null)
    resetForm()
  }

  const handleEdit = (profile: TLSFingerprintProfile) => {
    setEditingProfile(profile)
    setForm({
      name: profile.name,
      description: profile.description,
      enable_grease: profile.enable_grease,
    })
    setFieldInputs({
      cipher_suites: formatNumericArray(profile.cipher_suites),
      curves: formatPlainNumericArray(profile.curves),
      point_formats: formatPlainNumericArray(profile.point_formats),
      signature_algorithms: formatNumericArray(profile.signature_algorithms),
      alpn_protocols: (profile.alpn_protocols ?? []).join(', '),
      supported_versions: formatNumericArray(profile.supported_versions),
      key_share_groups: formatPlainNumericArray(profile.key_share_groups),
      psk_modes: formatPlainNumericArray(profile.psk_modes),
      extensions: formatNumericArray(profile.extensions),
    })
    setShowEditModal(true)
  }

  const handleDelete = (profile: TLSFingerprintProfile) => {
    setDeletingProfile(profile)
    setShowDeleteDialog(true)
  }

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      useAppStore.getState().showError(tRef.current('admin.tlsFingerprintProfiles.form.name') + ' ' + tRef.current('common.required'))
      return
    }

    setSubmitting(true)
    try {
      const data = {
        name: form.name.trim(),
        // On edit, '' clears the description; null would keep the old value.
        description: form.description?.trim() || (editingProfile ? '' : null),
        enable_grease: form.enable_grease,
        cipher_suites: parseNumericArray(fieldInputs.cipher_suites),
        curves: parseNumericArray(fieldInputs.curves),
        point_formats: parseNumericArray(fieldInputs.point_formats),
        signature_algorithms: parseNumericArray(fieldInputs.signature_algorithms),
        alpn_protocols: parseStringArray(fieldInputs.alpn_protocols),
        supported_versions: parseNumericArray(fieldInputs.supported_versions),
        key_share_groups: parseNumericArray(fieldInputs.key_share_groups),
        psk_modes: parseNumericArray(fieldInputs.psk_modes),
        extensions: parseNumericArray(fieldInputs.extensions)
      }

      if (showEditModal && editingProfile) {
        await adminAPI.tlsFingerprintProfiles.update(editingProfile.id, data)
        useAppStore.getState().showSuccess(tRef.current('admin.tlsFingerprintProfiles.updateSuccess'))
      } else {
        await adminAPI.tlsFingerprintProfiles.create(data)
        useAppStore.getState().showSuccess(tRef.current('admin.tlsFingerprintProfiles.createSuccess'))
      }

      closeFormModal()
      void loadProfiles()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || tRef.current('admin.tlsFingerprintProfiles.saveFailed'))
      console.error('Error saving TLS fingerprint profile:', error)
    } finally {
      setSubmitting(false)
    }
  }

  const confirmDelete = async () => {
    if (!deletingProfile) return

    try {
      await adminAPI.tlsFingerprintProfiles.delete(deletingProfile.id)
      useAppStore.getState().showSuccess(tRef.current('admin.tlsFingerprintProfiles.deleteSuccess'))
      setShowDeleteDialog(false)
      setDeletingProfile(null)
      void loadProfiles()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || tRef.current('admin.tlsFingerprintProfiles.deleteFailed'))
      console.error('Error deleting TLS fingerprint profile:', error)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.tlsFingerprintProfiles.title')}
              width="wide"
              onClose={() => emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm surface-muted">{t('admin.tlsFingerprintProfiles.description')}</p>
                  <button className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
                    <Icon className="mr-1" name="plus" size="sm" />
                    {" "}
                    {t('admin.tlsFingerprintProfiles.createProfile')}
                  </button>
                </div>
                {loading ? <div className="flex items-center justify-center py-8"><Icon className="animate-spin text-gray-400" name="refresh" size="lg" /></div> : profiles.length === 0 ? <div className="state-card">
                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full surface-inset"><Icon className="text-gray-400" name="shield" size="lg" /></div>
                    <h4 className="mb-1 text-sm font-medium text-gray-900 dark:text-white">{t('admin.tlsFingerprintProfiles.noProfiles')}</h4>
                    <p className="text-sm surface-muted">{t('admin.tlsFingerprintProfiles.createFirstProfile')}</p>
                  </div> : <div className="record-table-scroll max-h-96 overflow-auto surface-subcard">
                    <table className="record-table record-table-cards min-w-[600px] divide-y divide-[var(--surface-edge)]">
                      <thead className="sticky top-0 surface-panel">
                        <tr>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.tlsFingerprintProfiles.columns.name')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.tlsFingerprintProfiles.columns.description')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.tlsFingerprintProfiles.columns.grease')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.tlsFingerprintProfiles.columns.alpn')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.tlsFingerprintProfiles.columns.actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {profiles.map((profile) => (<tr className="hover:surface-hover" key={profile.id}>
                            <td data-label={t('admin.tlsFingerprintProfiles.columns.name')} data-primary className="px-3 py-2"><div className="font-medium text-gray-900 dark:text-white text-sm">{profile.name}</div></td>
                            <td data-label={t('admin.tlsFingerprintProfiles.columns.description')} className="px-3 py-2">
                              {profile.description ? <div className="text-sm max-w-xs truncate surface-muted">{profile.description}</div> : <div className="text-xs surface-muted">—</div>}
                            </td>
                            <td data-label={t('admin.tlsFingerprintProfiles.columns.grease')} className="px-3 py-2">
                              <Icon className={cls(profile.enable_grease ? 'text-green-500' : 'text-gray-400')}
                                name={profile.enable_grease ? 'check' : 'lock'}
                                size="sm" />
                            </td>
                            <td data-label={t('admin.tlsFingerprintProfiles.columns.alpn')} className="px-3 py-2">
                              {profile.alpn_protocols?.length ? <div className="flex flex-wrap gap-1">
                                  {profile.alpn_protocols.slice(0, 3).map((proto) => (<span className="badge badge-primary text-xs" key={proto}>{proto}</span>))}
                                  {profile.alpn_protocols.length > 3 ? <span className="text-xs surface-muted">{" +"}{profile.alpn_protocols.length - 3}</span> : null}
                                </div> : <div className="text-xs surface-muted">—</div>}
                            </td>
                            <td data-actions className="px-3 py-2">
                              <div className="flex items-center gap-1">
                                <button className="p-1 hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                                  onClick={() => handleEdit(profile)}
                                  title={t('common.edit')}><Icon name="edit" size="sm" /></button>
                                <button className="p-1 hover:text-red-600 dark:hover:text-red-400 surface-control surface-muted"
                                  onClick={() => handleDelete(profile)}
                                  title={t('common.delete')}><Icon name="trash" size="sm" /></button>
                              </div>
                            </td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>}
              </div>
              <BaseDialog open={showCreateModal || showEditModal}
                title={showEditModal ? t('admin.tlsFingerprintProfiles.editProfile') : t('admin.tlsFingerprintProfiles.createProfile')}
                width="wide"
                zIndex={60}
                onClose={closeFormModal}
                footer={<Fragment><div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" onClick={closeFormModal} type="button">{t('common.cancel')}</button>
                    <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
                      {submitting ? <Icon className="mr-1 animate-spin" name="refresh" size="sm" /> : null}
                      {showEditModal ? t('common.update') : t('common.create')}
                    </button>
                  </div></Fragment>}>
                <form className="space-y-4" onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                  <section className="modal-section">
                    <label className="input-label">{t('admin.tlsFingerprintProfiles.form.pasteYaml')}</label>
                    <textarea className="input font-mono text-xs"
                      rows={4}
                      placeholder={t('admin.tlsFingerprintProfiles.form.pasteYamlPlaceholder')}
                      onPaste={handleYamlPaste}
                      value={yamlInput ?? ''}
                      onChange={($event: any) => { setYamlInput($event.target.value) }}></textarea>
                    <div className="mt-1 flex items-center gap-2">
                      <button className="btn btn-secondary btn-sm" type="button" onClick={parseYamlInput}>{t('admin.tlsFingerprintProfiles.form.parseYaml')}</button>
                      <p className="text-xs surface-muted">{t('admin.tlsFingerprintProfiles.form.pasteYamlHint')}</p>
                    </div>
                  </section>
                  <section className="modal-section">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.tlsFingerprintProfiles.form.name')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.tlsFingerprintProfiles.form.namePlaceholder')}
                        value={form.name ?? ''}
                        onChange={($event: any) => { setForm(current => ({ ...current, name: $event.target.value })) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.tlsFingerprintProfiles.form.description')}</label>
                      <input className="input"
                        type="text"
                        placeholder={t('admin.tlsFingerprintProfiles.form.descriptionPlaceholder')}
                        value={form.description ?? ''}
                        onChange={($event: any) => { setForm(current => ({ ...current, description: $event.target.value })) }} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Toggle modelValue={form.enable_grease} onChange={(v: any) => { setForm(current => ({ ...current, enable_grease: v })) }} />
                    <div>
                      <span className="text-sm font-medium surface-muted">{t('admin.tlsFingerprintProfiles.form.enableGrease')}</span>
                      <p className="text-xs surface-muted">{t('admin.tlsFingerprintProfiles.form.enableGreaseHint')}</p>
                    </div>
                  </div>
                  </section>
                  <section className="modal-section">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.cipherSuites')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x1301, 0x1302, 0xc02c'}
                        value={fieldInputs.cipher_suites ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, cipher_suites: $event.target.value })) }}></textarea>
                      <p className="input-hint text-xs">{t('admin.tlsFingerprintProfiles.form.cipherSuitesHint')}</p>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.curves')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'29, 23, 24'}
                        value={fieldInputs.curves ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, curves: $event.target.value })) }}></textarea>
                      <p className="input-hint text-xs">{t('admin.tlsFingerprintProfiles.form.curvesHint')}</p>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.signatureAlgorithms')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x0403, 0x0804, 0x0401'}
                        value={fieldInputs.signature_algorithms ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, signature_algorithms: $event.target.value })) }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.supportedVersions')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x0304, 0x0303'}
                        value={fieldInputs.supported_versions ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, supported_versions: $event.target.value })) }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.keyShareGroups')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'29, 23'}
                        value={fieldInputs.key_share_groups ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, key_share_groups: $event.target.value })) }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.extensions')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x0000, 0x0005, 0x000a'}
                        value={fieldInputs.extensions ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, extensions: $event.target.value })) }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.pointFormats')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0'}
                        value={fieldInputs.point_formats ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, point_formats: $event.target.value })) }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.pskModes')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'1'}
                        value={fieldInputs.psk_modes ?? ''}
                        onChange={($event: any) => { setFieldInputs(current => ({ ...current, psk_modes: $event.target.value })) }}></textarea>
                    </div>
                  </div>
                  <div>
                    <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.alpnProtocols')}</label>
                    <textarea className="input font-mono text-xs"
                      rows={2}
                      placeholder={'h2, http/1.1'}
                      value={fieldInputs.alpn_protocols ?? ''}
                      onChange={($event: any) => { setFieldInputs(current => ({ ...current, alpn_protocols: $event.target.value })) }}></textarea>
                  </div>
                  </section>
                </form>
              </BaseDialog>
              <ConfirmDialog open={showDeleteDialog}
                title={t('admin.tlsFingerprintProfiles.deleteProfile')}
                message={t('admin.tlsFingerprintProfiles.deleteConfirmMessage', { name: deletingProfile?.name })}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                danger={true}
                onConfirm={confirmDelete}
                onClose={() => setShowDeleteDialog(false)} />
            </BaseDialog>
    </>
  )
}
