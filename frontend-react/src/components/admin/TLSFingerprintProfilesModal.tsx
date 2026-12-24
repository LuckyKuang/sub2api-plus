/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/admin/TLSFingerprintProfilesModal.vue
import { useSetup, ref, reactive, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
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

export default function TLSFingerprintProfilesModal(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    void emit // suppress unused warning - emit is used via $emit in template

    const { t } = useI18n()
    const appStore = useAppStore()

    const profiles = ref<TLSFingerprintProfile[]>([])
    const loading = ref(false)
    const submitting = ref(false)
    const showCreateModal = ref(false)
    const showEditModal = ref(false)
    const showDeleteDialog = ref(false)
    const editingProfile = ref<TLSFingerprintProfile | null>(null)
    const deletingProfile = ref<TLSFingerprintProfile | null>(null)
    const yamlInput = ref('')
    let loadGeneration = 0

    // Raw string inputs for array fields
    const fieldInputs = reactive({
      cipher_suites: '',
      curves: '',
      point_formats: '',
      signature_algorithms: '',
      alpn_protocols: '',
      supported_versions: '',
      key_share_groups: '',
      psk_modes: '',
      extensions: ''
    })

    const form = reactive({
      name: '',
      description: null as string | null,
      enable_grease: false
    })

    // Load profiles when dialog opens
    watch(() => props.show, (newVal) => {
      if (newVal) {
        loadProfiles()
      } else {
        loadGeneration++
      }
    })

    const loadProfiles = async () => {
      const generation = ++loadGeneration
      loading.value = true
      try {
        const result = await adminAPI.tlsFingerprintProfiles.list()
        if (generation !== loadGeneration) return
        profiles.value = result
      } catch (error) {
        if (generation !== loadGeneration) return
        appStore.showError(t('admin.tlsFingerprintProfiles.loadFailed'))
        console.error('Error loading TLS fingerprint profiles:', error)
      } finally {
        if (generation === loadGeneration) loading.value = false
      }
    }

    const resetForm = () => {
      form.name = ''
      form.description = null
      form.enable_grease = false
      fieldInputs.cipher_suites = ''
      fieldInputs.curves = ''
      fieldInputs.point_formats = ''
      fieldInputs.signature_algorithms = ''
      fieldInputs.alpn_protocols = ''
      fieldInputs.supported_versions = ''
      fieldInputs.key_share_groups = ''
      fieldInputs.psk_modes = ''
      fieldInputs.extensions = ''
      yamlInput.value = ''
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
      const text = yamlInput.value.trim()
      if (!text) return

      // Simple YAML parser for flat key-value structure
      // Extracts "key: value" lines, handling arrays like [1, 2, 3] and ["h2", "http/1.1"]
      const lines = text.split('\n')

      let foundName = false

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
              form.name = unquoted
              foundName = true
            }
            break
          }
          case 'enable_grease':
            form.enable_grease = value === 'true'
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
              fieldInputs[key as keyof typeof fieldInputs] = inner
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
              fieldInputs.alpn_protocols = inner
                .split(',')
                .map(s => s.trim().replace(/^["']|["']$/g, ''))
                .filter(s => s.length > 0)
                .join(', ')
            }
            break
          }
        }
      }

      if (foundName) {
        appStore.showSuccess(t('admin.tlsFingerprintProfiles.form.yamlParsed'))
      } else {
        appStore.showError(t('admin.tlsFingerprintProfiles.form.yamlParseFailed'))
      }
    }

    // Auto-parse on paste event
    const handleYamlPaste = () => {
      // Use nextTick to ensure v-model has updated
      setTimeout(() => parseYamlInput(), 50)
    }

    const closeFormModal = () => {
      showCreateModal.value = false
      showEditModal.value = false
      editingProfile.value = null
      resetForm()
    }

    // Parse a comma-separated string of numbers supporting both hex (0x...) and decimal
    const parseNumericArray = (input: string): number[] => {
      if (!input.trim()) return []
      return input
        .split(',')
        .map(s => s.trim())
        .filter(s => s.length > 0)
        .map(s => s.startsWith('0x') || s.startsWith('0X') ? parseInt(s, 16) : parseInt(s, 10))
        .filter(n => !isNaN(n))
    }

    // Parse a comma-separated string of string values
    const parseStringArray = (input: string): string[] => {
      if (!input.trim()) return []
      return input
        .split(',')
        .map(s => s.trim())
        .filter(s => s.length > 0)
    }

    // Format a number as hex with 0x prefix and 4-digit padding
    const formatHex = (n: number): string => '0x' + n.toString(16).padStart(4, '0')

    // Format numeric arrays for display in textarea (null-safe)
    const formatNumericArray = (arr: number[] | null | undefined): string => (arr ?? []).map(formatHex).join(', ')

    // For point_formats and psk_modes (uint8), show as plain numbers (null-safe)
    const formatPlainNumericArray = (arr: number[] | null | undefined): string => (arr ?? []).join(', ')

    const handleEdit = (profile: TLSFingerprintProfile) => {
      editingProfile.value = profile
      form.name = profile.name
      form.description = profile.description
      form.enable_grease = profile.enable_grease
      fieldInputs.cipher_suites = formatNumericArray(profile.cipher_suites)
      fieldInputs.curves = formatPlainNumericArray(profile.curves)
      fieldInputs.point_formats = formatPlainNumericArray(profile.point_formats)
      fieldInputs.signature_algorithms = formatNumericArray(profile.signature_algorithms)
      fieldInputs.alpn_protocols = (profile.alpn_protocols ?? []).join(', ')
      fieldInputs.supported_versions = formatNumericArray(profile.supported_versions)
      fieldInputs.key_share_groups = formatPlainNumericArray(profile.key_share_groups)
      fieldInputs.psk_modes = formatPlainNumericArray(profile.psk_modes)
      fieldInputs.extensions = formatNumericArray(profile.extensions)
      showEditModal.value = true
    }

    const handleDelete = (profile: TLSFingerprintProfile) => {
      deletingProfile.value = profile
      showDeleteDialog.value = true
    }

    const handleSubmit = async () => {
      if (!form.name.trim()) {
        appStore.showError(t('admin.tlsFingerprintProfiles.form.name') + ' ' + t('common.required'))
        return
      }

      submitting.value = true
      try {
        const data = {
          name: form.name.trim(),
          // On edit, '' clears the description; null would keep the old value.
          description: form.description?.trim() || (editingProfile.value ? '' : null),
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

        if (showEditModal.value && editingProfile.value) {
          await adminAPI.tlsFingerprintProfiles.update(editingProfile.value.id, data)
          appStore.showSuccess(t('admin.tlsFingerprintProfiles.updateSuccess'))
        } else {
          await adminAPI.tlsFingerprintProfiles.create(data)
          appStore.showSuccess(t('admin.tlsFingerprintProfiles.createSuccess'))
        }

        closeFormModal()
        loadProfiles()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.tlsFingerprintProfiles.saveFailed'))
        console.error('Error saving TLS fingerprint profile:', error)
      } finally {
        submitting.value = false
      }
    }

    const confirmDelete = async () => {
      if (!deletingProfile.value) return

      try {
        await adminAPI.tlsFingerprintProfiles.delete(deletingProfile.value.id)
        appStore.showSuccess(t('admin.tlsFingerprintProfiles.deleteSuccess'))
        showDeleteDialog.value = false
        deletingProfile.value = null
        loadProfiles()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.tlsFingerprintProfiles.deleteFailed'))
        console.error('Error deleting TLS fingerprint profile:', error)
      }
    }

    return { t, handleEdit, handleDelete, closeFormModal, handleSubmit, handleYamlPaste, parseYamlInput, form, fieldInputs, confirmDelete, showCreateModal, loading, profiles, showEditModal, submitting, yamlInput, showDeleteDialog, deletingProfile }
  }, props)
  const { t, handleEdit, handleDelete, closeFormModal, handleSubmit, handleYamlPaste, parseYamlInput, form, fieldInputs, confirmDelete, showCreateModal, loading, profiles, showEditModal, submitting, yamlInput, showDeleteDialog, deletingProfile } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.tlsFingerprintProfiles.title')}
              width="wide"
              onClose={() => $emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={() => $emit('close')}>{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm surface-muted">{t('admin.tlsFingerprintProfiles.description')}</p>
                  <button className="btn btn-primary btn-sm" onClick={() => showCreateModal.value = true}>
                    <Icon className="mr-1" name="plus" size="sm" />
                    {" "}
                    {t('admin.tlsFingerprintProfiles.createProfile')}
                  </button>
                </div>
                {loading.value ? <div className="flex items-center justify-center py-8"><Icon className="animate-spin text-gray-400" name="refresh" size="lg" /></div> : profiles.value.length === 0 ? <div className="py-8 text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full surface-inset"><Icon className="text-gray-400" name="shield" size="lg" /></div>
                    <h4 className="mb-1 text-sm font-medium text-gray-900 dark:text-white">{t('admin.tlsFingerprintProfiles.noProfiles')}</h4>
                    <p className="text-sm surface-muted">{t('admin.tlsFingerprintProfiles.createFirstProfile')}</p>
                  </div> : <div className="record-table-scroll max-h-96 overflow-auto rounded-lg border border-[var(--surface-edge)]">
                    <table className="record-table min-w-full divide-y divide-[var(--surface-edge)]">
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
                        {vFor(profiles.value, (profile) => (<tr className="hover:surface-hover" key={profile.id}>
                            <td className="px-3 py-2"><div className="font-medium text-gray-900 dark:text-white text-sm">{profile.name}</div></td>
                            <td className="px-3 py-2">
                              {profile.description ? <div className="text-sm max-w-xs truncate surface-muted">{profile.description}</div> : <div className="text-xs surface-muted">—</div>}
                            </td>
                            <td className="px-3 py-2">
                              <Icon className={cls(profile.enable_grease ? 'text-green-500' : 'text-gray-400')}
                                name={profile.enable_grease ? 'check' : 'lock'}
                                size="sm" />
                            </td>
                            <td className="px-3 py-2">
                              {profile.alpn_protocols?.length ? <div className="flex flex-wrap gap-1">
                                  {vFor(profile.alpn_protocols.slice(0, 3), (proto) => (<span className="badge badge-primary text-xs" key={proto}>{proto}</span>))}
                                  {profile.alpn_protocols.length > 3 ? <span className="text-xs surface-muted">{" +"}{profile.alpn_protocols.length - 3}</span> : null}
                                </div> : <div className="text-xs surface-muted">—</div>}
                            </td>
                            <td className="px-3 py-2">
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
              <BaseDialog open={showCreateModal.value || showEditModal.value}
                title={showEditModal.value ? t('admin.tlsFingerprintProfiles.editProfile') : t('admin.tlsFingerprintProfiles.createProfile')}
                width="wide"
                zIndex={60}
                onClose={closeFormModal}
                footer={<Fragment><div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" onClick={closeFormModal} type="button">{t('common.cancel')}</button>
                    <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting.value}>
                      {submitting.value ? <Icon className="mr-1 animate-spin" name="refresh" size="sm" /> : null}
                      {showEditModal.value ? t('common.update') : t('common.create')}
                    </button>
                  </div></Fragment>}>
                <form className="space-y-4" onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                  <div>
                    <label className="input-label">{t('admin.tlsFingerprintProfiles.form.pasteYaml')}</label>
                    <textarea className="input font-mono text-xs"
                      rows={4}
                      placeholder={t('admin.tlsFingerprintProfiles.form.pasteYamlPlaceholder')}
                      onPaste={handleYamlPaste}
                      value={yamlInput.value ?? ''}
                      onChange={($event: any) => { yamlInput.value = $event.target.value }}></textarea>
                    <div className="mt-1 flex items-center gap-2">
                      <button className="btn btn-secondary btn-sm" type="button" onClick={parseYamlInput}>{t('admin.tlsFingerprintProfiles.form.parseYaml')}</button>
                      <p className="text-xs surface-muted">{t('admin.tlsFingerprintProfiles.form.pasteYamlHint')}</p>
                    </div>
                  </div>
                  <hr className="border-[var(--surface-edge)]" />
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.tlsFingerprintProfiles.form.name')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.tlsFingerprintProfiles.form.namePlaceholder')}
                        value={form.name ?? ''}
                        onChange={($event: any) => { form.name = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.tlsFingerprintProfiles.form.description')}</label>
                      <input className="input"
                        type="text"
                        placeholder={t('admin.tlsFingerprintProfiles.form.descriptionPlaceholder')}
                        value={form.description ?? ''}
                        onChange={($event: any) => { form.description = $event.target.value }} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Toggle modelValue={form.enable_grease} onChange={(v: any) => { form.enable_grease = v }} />
                    <div>
                      <span className="text-sm font-medium surface-muted">{t('admin.tlsFingerprintProfiles.form.enableGrease')}</span>
                      <p className="text-xs surface-muted">{t('admin.tlsFingerprintProfiles.form.enableGreaseHint')}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.cipherSuites')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x1301, 0x1302, 0xc02c'}
                        value={fieldInputs.cipher_suites ?? ''}
                        onChange={($event: any) => { fieldInputs.cipher_suites = $event.target.value }}></textarea>
                      <p className="input-hint text-xs">{t('admin.tlsFingerprintProfiles.form.cipherSuitesHint')}</p>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.curves')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'29, 23, 24'}
                        value={fieldInputs.curves ?? ''}
                        onChange={($event: any) => { fieldInputs.curves = $event.target.value }}></textarea>
                      <p className="input-hint text-xs">{t('admin.tlsFingerprintProfiles.form.curvesHint')}</p>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.signatureAlgorithms')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x0403, 0x0804, 0x0401'}
                        value={fieldInputs.signature_algorithms ?? ''}
                        onChange={($event: any) => { fieldInputs.signature_algorithms = $event.target.value }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.supportedVersions')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x0304, 0x0303'}
                        value={fieldInputs.supported_versions ?? ''}
                        onChange={($event: any) => { fieldInputs.supported_versions = $event.target.value }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.keyShareGroups')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'29, 23'}
                        value={fieldInputs.key_share_groups ?? ''}
                        onChange={($event: any) => { fieldInputs.key_share_groups = $event.target.value }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.extensions')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0x0000, 0x0005, 0x000a'}
                        value={fieldInputs.extensions ?? ''}
                        onChange={($event: any) => { fieldInputs.extensions = $event.target.value }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.pointFormats')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'0'}
                        value={fieldInputs.point_formats ?? ''}
                        onChange={($event: any) => { fieldInputs.point_formats = $event.target.value }}></textarea>
                    </div>
                    <div>
                      <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.pskModes')}</label>
                      <textarea className="input font-mono text-xs"
                        rows={2}
                        placeholder={'1'}
                        value={fieldInputs.psk_modes ?? ''}
                        onChange={($event: any) => { fieldInputs.psk_modes = $event.target.value }}></textarea>
                    </div>
                  </div>
                  <div>
                    <label className="input-label text-xs">{t('admin.tlsFingerprintProfiles.form.alpnProtocols')}</label>
                    <textarea className="input font-mono text-xs"
                      rows={2}
                      placeholder={'h2, http/1.1'}
                      value={fieldInputs.alpn_protocols ?? ''}
                      onChange={($event: any) => { fieldInputs.alpn_protocols = $event.target.value }}></textarea>
                  </div>
                </form>
              </BaseDialog>
              <ConfirmDialog open={showDeleteDialog.value}
                title={t('admin.tlsFingerprintProfiles.deleteProfile')}
                message={t('admin.tlsFingerprintProfiles.deleteConfirmMessage', { name: deletingProfile.value?.name })}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                danger={true}
                onConfirm={confirmDelete}
                onClose={() => showDeleteDialog.value = false} />
            </BaseDialog>
    </>
  )
}
