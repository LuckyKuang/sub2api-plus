/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { adminAPI } from '@/api/admin'
import type { ErrorPassthroughRule } from '@/api/admin/errorPassthrough'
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

interface RuleForm {
  name: string
  enabled: boolean
  priority: number
  match_mode: 'any' | 'all'
  platforms: string[]
  passthrough_code: boolean
  response_code: number | null
  passthrough_body: boolean
  custom_message: string | null
  skip_monitoring: boolean
  description: string | null
}

function emptyForm(): RuleForm {
  return {
    name: '',
    enabled: true,
    priority: 0,
    match_mode: 'any',
    platforms: [],
    passthrough_code: true,
    response_code: null,
    passthrough_body: true,
    custom_message: null,
    skip_monitoring: false,
    description: null,
  }
}

export default function ErrorPassthroughRulesModal(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  const [rules, setRules] = useState<ErrorPassthroughRule[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [editingRule, setEditingRule] = useState<ErrorPassthroughRule | null>(null)
  const [deletingRule, setDeletingRule] = useState<ErrorPassthroughRule | null>(null)

  // Form inputs for arrays
  const [errorCodesInput, setErrorCodesInput] = useState('')
  const [keywordsInput, setKeywordsInput] = useState('')

  const [form, setForm] = useState<RuleForm>(emptyForm)

  const matchModeOptions = [
    { value: 'any' as const, label: t('admin.errorPassthrough.matchMode.any'), description: t('admin.errorPassthrough.matchMode.anyHint') },
    { value: 'all' as const, label: t('admin.errorPassthrough.matchMode.all'), description: t('admin.errorPassthrough.matchMode.allHint') }
  ]

  const platformOptions = CONCRETE_PLATFORM_OPTIONS

  const loadRules = async () => {
    setLoading(true)
    try {
      setRules(await adminAPI.errorPassthrough.list())
    } catch (error) {
      useAppStore.getState().showError(tRef.current('admin.errorPassthrough.failedToLoad'))
      console.error('Error loading rules:', error)
    } finally {
      setLoading(false)
    }
  }

  // Load rules when dialog opens
  useEffect(() => {
    if (props.show) {
      void loadRules()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const resetForm = () => {
    setForm(emptyForm())
    setErrorCodesInput('')
    setKeywordsInput('')
  }

  const closeFormModal = () => {
    setShowCreateModal(false)
    setShowEditModal(false)
    setEditingRule(null)
    resetForm()
  }

  const handleEdit = (rule: ErrorPassthroughRule) => {
    setEditingRule(rule)
    setForm({
      name: rule.name,
      enabled: rule.enabled,
      priority: rule.priority,
      match_mode: rule.match_mode,
      platforms: [...rule.platforms],
      passthrough_code: rule.passthrough_code,
      response_code: rule.response_code,
      passthrough_body: rule.passthrough_body,
      custom_message: rule.custom_message,
      skip_monitoring: rule.skip_monitoring,
      description: rule.description,
    })
    setErrorCodesInput(rule.error_codes.join(', '))
    setKeywordsInput(rule.keywords.join('\n'))
    setShowEditModal(true)
  }

  const handleDelete = (rule: ErrorPassthroughRule) => {
    setDeletingRule(rule)
    setShowDeleteDialog(true)
  }

  const parseErrorCodes = (): number[] => {
    if (!errorCodesInput.trim()) return []
    return errorCodesInput
      .split(/[,\s]+/)
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !isNaN(n) && n > 0)
  }

  const parseKeywords = (): string[] => {
    if (!keywordsInput.trim()) return []
    return keywordsInput
      .split('\n')
      .map(s => s.trim())
      .filter(s => s.length > 0)
  }

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      useAppStore.getState().showError(tRef.current('admin.errorPassthrough.nameRequired'))
      return
    }

    const errorCodes = parseErrorCodes()
    const keywords = parseKeywords()

    if (errorCodes.length === 0 && keywords.length === 0) {
      useAppStore.getState().showError(tRef.current('admin.errorPassthrough.conditionsRequired'))
      return
    }

    setSubmitting(true)
    try {
      const data = {
        name: form.name.trim(),
        enabled: form.enabled,
        priority: form.priority,
        error_codes: errorCodes,
        keywords: keywords,
        match_mode: form.match_mode,
        platforms: form.platforms,
        passthrough_code: form.passthrough_code,
        response_code: form.passthrough_code ? null : form.response_code,
        passthrough_body: form.passthrough_body,
        custom_message: form.passthrough_body ? null : form.custom_message,
        skip_monitoring: form.skip_monitoring,
        // On edit, '' clears the description; null would keep the old value.
        description: form.description?.trim() || (editingRule ? '' : null)
      }

      if (showEditModal && editingRule) {
        await adminAPI.errorPassthrough.update(editingRule.id, data)
        useAppStore.getState().showSuccess(tRef.current('admin.errorPassthrough.ruleUpdated'))
      } else {
        await adminAPI.errorPassthrough.create(data)
        useAppStore.getState().showSuccess(tRef.current('admin.errorPassthrough.ruleCreated'))
      }

      closeFormModal()
      void loadRules()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || tRef.current('admin.errorPassthrough.failedToSave'))
      console.error('Error saving rule:', error)
    } finally {
      setSubmitting(false)
    }
  }

  const toggleEnabled = async (rule: ErrorPassthroughRule) => {
    try {
      const updated = await adminAPI.errorPassthrough.toggleEnabled(rule.id, !rule.enabled)
      setRules(current => current.map(item => item.id === rule.id ? { ...item, enabled: updated.enabled } : item))
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || tRef.current('admin.errorPassthrough.failedToToggle'))
      console.error('Error toggling rule:', error)
    }
  }

  const confirmDelete = async () => {
    if (!deletingRule) return

    try {
      await adminAPI.errorPassthrough.delete(deletingRule.id)
      useAppStore.getState().showSuccess(tRef.current('admin.errorPassthrough.ruleDeleted'))
      setShowDeleteDialog(false)
      setDeletingRule(null)
      void loadRules()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || tRef.current('admin.errorPassthrough.failedToDelete'))
      console.error('Error deleting rule:', error)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.errorPassthrough.title')}
              width="extra-wide"
              onClose={() => emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm surface-muted">{t('admin.errorPassthrough.description')}</p>
                  <button className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
                    <Icon className="mr-1" name="plus" size="sm" />
                    {" "}
                    {t('admin.errorPassthrough.createRule')}
                  </button>
                </div>
                {loading ? <div className="flex items-center justify-center py-8"><Icon className="animate-spin text-gray-400" name="refresh" size="lg" /></div> : rules.length === 0 ? <div className="state-card">
                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full surface-inset"><Icon className="text-gray-400" name="shield" size="lg" /></div>
                    <h4 className="mb-1 text-sm font-medium text-gray-900 dark:text-white">{t('admin.errorPassthrough.noRules')}</h4>
                    <p className="text-sm surface-muted">{t('admin.errorPassthrough.createFirstRule')}</p>
                  </div> : <div className="record-table-scroll max-h-96 overflow-auto surface-subcard">
                    <table className="record-table record-table-cards min-w-[680px] divide-y divide-[var(--surface-edge)]">
                      <thead className="sticky top-0 surface-panel">
                        <tr>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.priority')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.name')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.conditions')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.platforms')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.behavior')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.status')}</th>
                          <th className="px-3 py-2 text-left text-xs font-medium uppercase surface-muted">{t('admin.errorPassthrough.columns.actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {rules.map((rule) => (<tr className="hover:surface-hover" key={rule.id}>
                            <td data-label={t('admin.errorPassthrough.columns.priority')} className="whitespace-nowrap px-3 py-2">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded surface-inset text-xs font-medium surface-muted">{rule.priority}</span>
                            </td>
                            <td data-label={t('admin.errorPassthrough.columns.name')} data-primary className="px-3 py-2">
                              <div className="font-medium text-gray-900 dark:text-white text-sm">{rule.name}</div>
                              {rule.description ? <div className="mt-0.5 text-xs max-w-xs truncate surface-muted">{rule.description}</div> : null}
                            </td>
                            <td data-label={t('admin.errorPassthrough.columns.conditions')} className="px-3 py-2">
                              <div className="flex flex-wrap gap-1 max-w-48">
                                {rule.error_codes.slice(0, 3).map((code) => (<span className="badge badge-danger text-xs" key={code}>{code}</span>))}
                                {rule.error_codes.length > 3 ? <span className="text-xs surface-muted">{" +"}{rule.error_codes.length - 3}</span> : null}
                                {rule.keywords.slice(0, 1).map((keyword) => (<span className="badge badge-gray text-xs" key={keyword}>{" \""}{keyword.length > 10 ? keyword.substring(0, 10) + '...' : keyword}{"\" "}</span>))}
                                {rule.keywords.length > 1 ? <span className="text-xs surface-muted">{" +"}{rule.keywords.length - 1}</span> : null}
                              </div>
                              <div className="mt-0.5 text-xs surface-muted">{t('admin.errorPassthrough.matchMode.' + rule.match_mode)}</div>
                            </td>
                            <td data-label={t('admin.errorPassthrough.columns.platforms')} className="px-3 py-2">
                              {rule.platforms.length === 0 ? <div className="text-xs surface-muted">{t('admin.errorPassthrough.allPlatforms')}</div> : <div className="flex flex-wrap gap-1">
                                  {rule.platforms.slice(0, 2).map((platform) => (<span className="badge badge-primary text-xs" key={platform}>{platform}</span>))}
                                  {rule.platforms.length > 2 ? <span className="text-xs surface-muted">{" +"}{rule.platforms.length - 2}</span> : null}
                                </div>}
                            </td>
                            <td data-label={t('admin.errorPassthrough.columns.behavior')} className="px-3 py-2">
                              <div className="text-xs space-y-0.5">
                                <div className="flex items-center gap-1">
                                  <Icon className={cls(rule.passthrough_code ? 'text-green-500' : 'text-gray-400')}
                                    name={rule.passthrough_code ? 'checkCircle' : 'xCircle'}
                                    size="xs" />
                                  <span className="surface-muted">
                                    {t('admin.errorPassthrough.code')}
                                    {": "}
                                    {rule.passthrough_code ? t('admin.errorPassthrough.passthrough') : (rule.response_code || '-')}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <Icon className={cls(rule.passthrough_body ? 'text-green-500' : 'text-gray-400')}
                                    name={rule.passthrough_body ? 'checkCircle' : 'xCircle'}
                                    size="xs" />
                                  <span className="surface-muted">
                                    {t('admin.errorPassthrough.body')}
                                    {": "}
                                    {rule.passthrough_body ? t('admin.errorPassthrough.passthrough') : t('admin.errorPassthrough.custom')}
                                  </span>
                                </div>
                                {rule.skip_monitoring ? <div className="flex items-center gap-1">
                                    <Icon className="text-yellow-500" name="checkCircle" size="xs" />
                                    <span className="surface-muted">{t('admin.errorPassthrough.skipMonitoring')}</span>
                                  </div> : null}
                              </div>
                            </td>
                            <td data-label={t('admin.errorPassthrough.columns.status')} className="px-3 py-2">
                              <Toggle modelValue={!!rule.enabled} onChange={() => toggleEnabled(rule)} />
                            </td>
                            <td data-actions className="px-3 py-2">
                              <div className="flex items-center gap-1">
                                <button className="p-1 hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                                  onClick={() => handleEdit(rule)}
                                  title={t('common.edit')}><Icon name="edit" size="sm" /></button>
                                <button className="p-1 hover:text-red-600 dark:hover:text-red-400 surface-control surface-muted"
                                  onClick={() => handleDelete(rule)}
                                  title={t('common.delete')}><Icon name="trash" size="sm" /></button>
                              </div>
                            </td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>}
              </div>
              <BaseDialog open={showCreateModal || showEditModal}
                title={showEditModal ? t('admin.errorPassthrough.editRule') : t('admin.errorPassthrough.createRule')}
                width="wide"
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
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.errorPassthrough.form.name')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.errorPassthrough.form.namePlaceholder')}
                        value={form.name ?? ''}
                        onChange={($event: any) => { setForm((current) => ({ ...current, name: $event.target.value })) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.errorPassthrough.form.priority')}</label>
                      <input className="input"
                        type="number"
                        min="0"
                        value={form.priority ?? ''}
                        onChange={($event: any) => { setForm((current) => ({ ...current, priority: Number($event.target.value) })) }} />
                      <p className="input-hint">{t('admin.errorPassthrough.form.priorityHint')}</p>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.errorPassthrough.form.description')}</label>
                    <input className="input"
                      type="text"
                      placeholder={t('admin.errorPassthrough.form.descriptionPlaceholder')}
                      value={form.description ?? ''}
                      onChange={($event: any) => { setForm((current) => ({ ...current, description: $event.target.value })) }} />
                  </div>
                  </section>
                  <section className="modal-section">
                    <h4 className="modal-section-title">{t('admin.errorPassthrough.form.matchConditions')}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="input-label text-xs">{t('admin.errorPassthrough.form.errorCodes')}</label>
                        <input className="input text-sm"
                          type="text"
                          placeholder={t('admin.errorPassthrough.form.errorCodesPlaceholder')}
                          value={errorCodesInput ?? ''}
                          onChange={($event: any) => { setErrorCodesInput($event.target.value) }} />
                        <p className="input-hint text-xs">{t('admin.errorPassthrough.form.errorCodesHint')}</p>
                      </div>
                      <div>
                        <label className="input-label text-xs">{t('admin.errorPassthrough.form.keywords')}</label>
                        <textarea className="input font-mono text-xs"
                          rows={2}
                          placeholder={t('admin.errorPassthrough.form.keywordsPlaceholder')}
                          value={keywordsInput ?? ''}
                          onChange={($event: any) => { setKeywordsInput($event.target.value) }}></textarea>
                        <p className="input-hint text-xs">{t('admin.errorPassthrough.form.keywordsHint')}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <label className="input-label text-xs">{t('admin.errorPassthrough.form.matchMode')}</label>
                      <div className="mt-1 space-y-2">
                        {matchModeOptions.map((option) => (<label className="flex items-start gap-2 cursor-pointer" key={option.value}>
                            <input className="mt-0.5 h-3.5 w-3.5 border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="radio"
                              value={option.value}
                              checked={form.match_mode === option.value}
                              onChange={() => { setForm((current) => ({ ...current, match_mode: option.value })) }} />
                            <div className="flex-1">
                              <span className="text-xs font-medium surface-muted">{option.label}</span>
                              <p className="text-xs surface-muted">{option.description}</p>
                            </div>
                          </label>))}
                      </div>
                    </div>
                    <div className="mt-3">
                      <label className="input-label text-xs">{t('admin.errorPassthrough.form.platforms')}</label>
                      <div className="flex flex-wrap gap-3">
                        {platformOptions.map((platform) => (<label className="inline-flex items-center gap-1.5" key={platform.value}>
                            <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              value={platform.value}
                              checked={form.platforms.includes(platform.value)}
                              onChange={($event: any) => { setForm((current) => ({ ...current, platforms: $event.target.checked ? [...current.platforms, platform.value] : current.platforms.filter((value: string) => value !== platform.value) })) }} />
                            <span className="text-xs surface-muted">{platform.label}</span>
                          </label>))}
                      </div>
                      <p className="input-hint text-xs mt-1">{t('admin.errorPassthrough.form.platformsHint')}</p>
                    </div>
                  </section>
                  <section className="modal-section">
                    <h4 className="modal-section-title">{t('admin.errorPassthrough.form.responseBehavior')}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="flex items-center gap-1.5">
                          <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            checked={form.passthrough_code}
                            onChange={($event: any) => { setForm((current) => ({ ...current, passthrough_code: $event.target.checked })) }} />
                          <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.passthroughCode')}</span>
                        </label>
                        {!form.passthrough_code ? <div className="mt-2">
                            <label className="input-label text-xs">{t('admin.errorPassthrough.form.responseCode')}</label>
                            <input className="input text-sm"
                              type="number"
                              min="100"
                              max="599"
                              placeholder="422"
                              value={form.response_code ?? ''}
                              onChange={($event: any) => { setForm((current) => ({ ...current, response_code: Number($event.target.value) })) }} />
                          </div> : null}
                      </div>
                      <div>
                        <label className="flex items-center gap-1.5">
                          <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            checked={form.passthrough_body}
                            onChange={($event: any) => { setForm((current) => ({ ...current, passthrough_body: $event.target.checked })) }} />
                          <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.passthroughBody')}</span>
                        </label>
                        {!form.passthrough_body ? <div className="mt-2">
                            <label className="input-label text-xs">{t('admin.errorPassthrough.form.customMessage')}</label>
                            <input className="input text-sm"
                              type="text"
                              placeholder={t('admin.errorPassthrough.form.customMessagePlaceholder')}
                              value={form.custom_message ?? ''}
                              onChange={($event: any) => { setForm((current) => ({ ...current, custom_message: $event.target.value })) }} />
                          </div> : null}
                      </div>
                    </div>
                  </section>
                  <section className="modal-section">
                    <div className="flex items-center gap-1.5">
                      <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-yellow-600 focus:ring-yellow-500"
                        type="checkbox"
                        checked={form.skip_monitoring}
                        onChange={($event: any) => { setForm((current) => ({ ...current, skip_monitoring: $event.target.checked })) }} />
                      <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.skipMonitoring')}</span>
                    </div>
                    <p className="input-hint text-xs">{t('admin.errorPassthrough.form.skipMonitoringHint')}</p>
                    <div className="flex items-center gap-1.5">
                      <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={form.enabled}
                        onChange={($event: any) => { setForm((current) => ({ ...current, enabled: $event.target.checked })) }} />
                      <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.enabled')}</span>
                    </div>
                  </section>
                </form>
              </BaseDialog>
              <ConfirmDialog open={showDeleteDialog}
                title={t('admin.errorPassthrough.deleteRule')}
                message={t('admin.errorPassthrough.deleteConfirm', { name: deletingRule?.name })}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                danger={true}
                onConfirm={confirmDelete}
                onClose={() => setShowDeleteDialog(false)} />
            </BaseDialog>
    </>
  )
}
