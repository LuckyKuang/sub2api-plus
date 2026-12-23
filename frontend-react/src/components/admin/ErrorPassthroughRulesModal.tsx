/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/admin/ErrorPassthroughRulesModal.vue
import { useSetup, ref, reactive, computed, watch, useI18n, cls, vFor, toNumber, chkChecked, chkNext, looseEq } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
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

export default function ErrorPassthroughRulesModal(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    void emit // suppress unused warning - emit is used via $emit in template

    const { t } = useI18n()
    const appStore = useAppStore()

    const rules = ref<ErrorPassthroughRule[]>([])
    const loading = ref(false)
    const submitting = ref(false)
    const showCreateModal = ref(false)
    const showEditModal = ref(false)
    const showDeleteDialog = ref(false)
    const editingRule = ref<ErrorPassthroughRule | null>(null)
    const deletingRule = ref<ErrorPassthroughRule | null>(null)

    // Form inputs for arrays
    const errorCodesInput = ref('')
    const keywordsInput = ref('')

    const form = reactive({
      name: '',
      enabled: true,
      priority: 0,
      match_mode: 'any' as 'any' | 'all',
      platforms: [] as string[],
      passthrough_code: true,
      response_code: null as number | null,
      passthrough_body: true,
      custom_message: null as string | null,
      skip_monitoring: false,
      description: null as string | null
    })

    const matchModeOptions = computed(() => [
      { value: 'any' as const, label: t('admin.errorPassthrough.matchMode.any'), description: t('admin.errorPassthrough.matchMode.anyHint') },
      { value: 'all' as const, label: t('admin.errorPassthrough.matchMode.all'), description: t('admin.errorPassthrough.matchMode.allHint') }
    ])

    const platformOptions = CONCRETE_PLATFORM_OPTIONS

    // Load rules when dialog opens
    watch(() => props.show, (newVal) => {
      if (newVal) {
        loadRules()
      }
    })

    const loadRules = async () => {
      loading.value = true
      try {
        rules.value = await adminAPI.errorPassthrough.list()
      } catch (error) {
        appStore.showError(t('admin.errorPassthrough.failedToLoad'))
        console.error('Error loading rules:', error)
      } finally {
        loading.value = false
      }
    }

    const resetForm = () => {
      form.name = ''
      form.enabled = true
      form.priority = 0
      form.match_mode = 'any'
      form.platforms = []
      form.passthrough_code = true
      form.response_code = null
      form.passthrough_body = true
      form.custom_message = null
      form.skip_monitoring = false
      form.description = null
      errorCodesInput.value = ''
      keywordsInput.value = ''
    }

    const closeFormModal = () => {
      showCreateModal.value = false
      showEditModal.value = false
      editingRule.value = null
      resetForm()
    }

    const handleEdit = (rule: ErrorPassthroughRule) => {
      editingRule.value = rule
      form.name = rule.name
      form.enabled = rule.enabled
      form.priority = rule.priority
      form.match_mode = rule.match_mode
      form.platforms = [...rule.platforms]
      form.passthrough_code = rule.passthrough_code
      form.response_code = rule.response_code
      form.passthrough_body = rule.passthrough_body
      form.custom_message = rule.custom_message
      form.skip_monitoring = rule.skip_monitoring
      form.description = rule.description
      errorCodesInput.value = rule.error_codes.join(', ')
      keywordsInput.value = rule.keywords.join('\n')
      showEditModal.value = true
    }

    const handleDelete = (rule: ErrorPassthroughRule) => {
      deletingRule.value = rule
      showDeleteDialog.value = true
    }

    const parseErrorCodes = (): number[] => {
      if (!errorCodesInput.value.trim()) return []
      return errorCodesInput.value
        .split(/[,\s]+/)
        .map(s => parseInt(s.trim(), 10))
        .filter(n => !isNaN(n) && n > 0)
    }

    const parseKeywords = (): string[] => {
      if (!keywordsInput.value.trim()) return []
      return keywordsInput.value
        .split('\n')
        .map(s => s.trim())
        .filter(s => s.length > 0)
    }

    const handleSubmit = async () => {
      if (!form.name.trim()) {
        appStore.showError(t('admin.errorPassthrough.nameRequired'))
        return
      }

      const errorCodes = parseErrorCodes()
      const keywords = parseKeywords()

      if (errorCodes.length === 0 && keywords.length === 0) {
        appStore.showError(t('admin.errorPassthrough.conditionsRequired'))
        return
      }

      submitting.value = true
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
          description: form.description?.trim() || (editingRule.value ? '' : null)
        }

        if (showEditModal.value && editingRule.value) {
          await adminAPI.errorPassthrough.update(editingRule.value.id, data)
          appStore.showSuccess(t('admin.errorPassthrough.ruleUpdated'))
        } else {
          await adminAPI.errorPassthrough.create(data)
          appStore.showSuccess(t('admin.errorPassthrough.ruleCreated'))
        }

        closeFormModal()
        loadRules()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.errorPassthrough.failedToSave'))
        console.error('Error saving rule:', error)
      } finally {
        submitting.value = false
      }
    }

    const toggleEnabled = async (rule: ErrorPassthroughRule) => {
      try {
        const updated = await adminAPI.errorPassthrough.toggleEnabled(rule.id, !rule.enabled)
        rule.enabled = updated.enabled
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.errorPassthrough.failedToToggle'))
        console.error('Error toggling rule:', error)
      }
    }

    const confirmDelete = async () => {
      if (!deletingRule.value) return

      try {
        await adminAPI.errorPassthrough.delete(deletingRule.value.id)
        appStore.showSuccess(t('admin.errorPassthrough.ruleDeleted'))
        showDeleteDialog.value = false
        deletingRule.value = null
        loadRules()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.errorPassthrough.failedToDelete'))
        console.error('Error deleting rule:', error)
      }
    }

    return { t, toggleEnabled, handleEdit, handleDelete, closeFormModal, handleSubmit, form, platformOptions, confirmDelete, showCreateModal, loading, rules, showEditModal, submitting, errorCodesInput, keywordsInput, matchModeOptions, showDeleteDialog, deletingRule }
  }, props)
  const { t, toggleEnabled, handleEdit, handleDelete, closeFormModal, handleSubmit, form, platformOptions, confirmDelete, showCreateModal, loading, rules, showEditModal, submitting, errorCodesInput, keywordsInput, matchModeOptions, showDeleteDialog, deletingRule } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.errorPassthrough.title')}
              width="extra-wide"
              onClose={() => $emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={() => $emit('close')}>{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm surface-muted">{t('admin.errorPassthrough.description')}</p>
                  <button className="btn btn-primary btn-sm" onClick={() => showCreateModal.value = true}>
                    <Icon className="mr-1" name="plus" size="sm" />
                    {" "}
                    {t('admin.errorPassthrough.createRule')}
                  </button>
                </div>
                {loading.value ? <div className="flex items-center justify-center py-8"><Icon className="animate-spin text-gray-400" name="refresh" size="lg" /></div> : rules.value.length === 0 ? <div className="py-8 text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full surface-inset"><Icon className="text-gray-400" name="shield" size="lg" /></div>
                    <h4 className="mb-1 text-sm font-medium text-gray-900 dark:text-white">{t('admin.errorPassthrough.noRules')}</h4>
                    <p className="text-sm surface-muted">{t('admin.errorPassthrough.createFirstRule')}</p>
                  </div> : <div className="record-table-scroll max-h-96 overflow-auto rounded-lg border border-[var(--surface-edge)]">
                    <table className="record-table min-w-full divide-y divide-[var(--surface-edge)]">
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
                        {vFor(rules.value, (rule) => (<tr className="hover:surface-hover" key={rule.id}>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded surface-inset text-xs font-medium surface-muted">{rule.priority}</span>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-medium text-gray-900 dark:text-white text-sm">{rule.name}</div>
                              {rule.description ? <div className="mt-0.5 text-xs max-w-xs truncate surface-muted">{rule.description}</div> : null}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1 max-w-48">
                                {vFor(rule.error_codes.slice(0, 3), (code) => (<span className="badge badge-danger text-xs" key={code}>{code}</span>))}
                                {rule.error_codes.length > 3 ? <span className="text-xs surface-muted">{" +"}{rule.error_codes.length - 3}</span> : null}
                                {vFor(rule.keywords.slice(0, 1), (keyword) => (<span className="badge badge-gray text-xs" key={keyword}>{" \""}{keyword.length > 10 ? keyword.substring(0, 10) + '...' : keyword}{"\" "}</span>))}
                                {rule.keywords.length > 1 ? <span className="text-xs surface-muted">{" +"}{rule.keywords.length - 1}</span> : null}
                              </div>
                              <div className="mt-0.5 text-xs surface-muted">{t('admin.errorPassthrough.matchMode.' + rule.match_mode)}</div>
                            </td>
                            <td className="px-3 py-2">
                              {rule.platforms.length === 0 ? <div className="text-xs surface-muted">{t('admin.errorPassthrough.allPlatforms')}</div> : <div className="flex flex-wrap gap-1">
                                  {vFor(rule.platforms.slice(0, 2), (platform) => (<span className="badge badge-primary text-xs" key={platform}>{platform}</span>))}
                                  {rule.platforms.length > 2 ? <span className="text-xs surface-muted">{" +"}{rule.platforms.length - 2}</span> : null}
                                </div>}
                            </td>
                            <td className="px-3 py-2">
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
                            <td className="px-3 py-2">
                              <Toggle modelValue={!!rule.enabled} onChange={() => toggleEnabled(rule)} />
                            </td>
                            <td className="px-3 py-2">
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
              <BaseDialog open={showCreateModal.value || showEditModal.value}
                title={showEditModal.value ? t('admin.errorPassthrough.editRule') : t('admin.errorPassthrough.createRule')}
                width="wide"
                onClose={closeFormModal}
                footer={<Fragment><div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" onClick={closeFormModal} type="button">{t('common.cancel')}</button>
                    <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting.value}>
                      {submitting.value ? <Icon className="mr-1 animate-spin" name="refresh" size="sm" /> : null}
                      {showEditModal.value ? t('common.update') : t('common.create')}
                    </button>
                  </div></Fragment>}>
                <form className="space-y-4" onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="input-label">{t('admin.errorPassthrough.form.name')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder={t('admin.errorPassthrough.form.namePlaceholder')}
                        value={form.name ?? ''}
                        onChange={($event: any) => { form.name = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.errorPassthrough.form.priority')}</label>
                      <input className="input"
                        type="number"
                        min="0"
                        value={form.priority ?? ''}
                        onChange={($event: any) => { form.priority = toNumber($event.target.value) }} />
                      <p className="input-hint">{t('admin.errorPassthrough.form.priorityHint')}</p>
                    </div>
                  </div>
                  <div>
                    <label className="input-label">{t('admin.errorPassthrough.form.description')}</label>
                    <input className="input"
                      type="text"
                      placeholder={t('admin.errorPassthrough.form.descriptionPlaceholder')}
                      value={form.description ?? ''}
                      onChange={($event: any) => { form.description = $event.target.value }} />
                  </div>
                  <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                    <h4 className="mb-2 text-sm font-medium text-gray-900 dark:text-white">{t('admin.errorPassthrough.form.matchConditions')}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="input-label text-xs">{t('admin.errorPassthrough.form.errorCodes')}</label>
                        <input className="input text-sm"
                          type="text"
                          placeholder={t('admin.errorPassthrough.form.errorCodesPlaceholder')}
                          value={errorCodesInput.value ?? ''}
                          onChange={($event: any) => { errorCodesInput.value = $event.target.value }} />
                        <p className="input-hint text-xs">{t('admin.errorPassthrough.form.errorCodesHint')}</p>
                      </div>
                      <div>
                        <label className="input-label text-xs">{t('admin.errorPassthrough.form.keywords')}</label>
                        <textarea className="input font-mono text-xs"
                          rows={2}
                          placeholder={t('admin.errorPassthrough.form.keywordsPlaceholder')}
                          value={keywordsInput.value ?? ''}
                          onChange={($event: any) => { keywordsInput.value = $event.target.value }}></textarea>
                        <p className="input-hint text-xs">{t('admin.errorPassthrough.form.keywordsHint')}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <label className="input-label text-xs">{t('admin.errorPassthrough.form.matchMode')}</label>
                      <div className="mt-1 space-y-2">
                        {vFor(matchModeOptions.value, (option) => (<label className="flex items-start gap-2 cursor-pointer" key={option.value}>
                            <input className="mt-0.5 h-3.5 w-3.5 border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="radio"
                              value={option.value}
                              checked={looseEq(form.match_mode, option.value)}
                              onChange={() => { form.match_mode = option.value }} />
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
                        {vFor(platformOptions, (platform) => (<label className="inline-flex items-center gap-1.5" key={platform.value}>
                            <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              value={platform.value}
                              checked={form.platforms.includes(platform.value)}
                              onChange={($event: any) => { form.platforms = $event.target.checked ? [...form.platforms, platform.value] : form.platforms.filter((value: string) => value !== platform.value) }} />
                            <span className="text-xs surface-muted">{platform.label}</span>
                          </label>))}
                      </div>
                      <p className="input-hint text-xs mt-1">{t('admin.errorPassthrough.form.platformsHint')}</p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                    <h4 className="mb-2 text-sm font-medium text-gray-900 dark:text-white">{t('admin.errorPassthrough.form.responseBehavior')}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="flex items-center gap-1.5">
                          <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            checked={chkChecked(form.passthrough_code, undefined, undefined)}
                            onChange={($event: any) => { form.passthrough_code = chkNext(form.passthrough_code, undefined, $event.target.checked, undefined, undefined) as any }} />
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
                              onChange={($event: any) => { form.response_code = toNumber($event.target.value) }} />
                          </div> : null}
                      </div>
                      <div>
                        <label className="flex items-center gap-1.5">
                          <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            checked={chkChecked(form.passthrough_body, undefined, undefined)}
                            onChange={($event: any) => { form.passthrough_body = chkNext(form.passthrough_body, undefined, $event.target.checked, undefined, undefined) as any }} />
                          <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.passthroughBody')}</span>
                        </label>
                        {!form.passthrough_body ? <div className="mt-2">
                            <label className="input-label text-xs">{t('admin.errorPassthrough.form.customMessage')}</label>
                            <input className="input text-sm"
                              type="text"
                              placeholder={t('admin.errorPassthrough.form.customMessagePlaceholder')}
                              value={form.custom_message ?? ''}
                              onChange={($event: any) => { form.custom_message = $event.target.value }} />
                          </div> : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-yellow-600 focus:ring-yellow-500"
                      type="checkbox"
                      checked={chkChecked(form.skip_monitoring, undefined, undefined)}
                      onChange={($event: any) => { form.skip_monitoring = chkNext(form.skip_monitoring, undefined, $event.target.checked, undefined, undefined) as any }} />
                    <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.skipMonitoring')}</span>
                  </div>
                  <p className="input-hint text-xs -mt-3">{t('admin.errorPassthrough.form.skipMonitoringHint')}</p>
                  <div className="flex items-center gap-1.5">
                    <input className="h-3.5 w-3.5 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      type="checkbox"
                      checked={chkChecked(form.enabled, undefined, undefined)}
                      onChange={($event: any) => { form.enabled = chkNext(form.enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                    <span className="text-xs font-medium surface-muted">{t('admin.errorPassthrough.form.enabled')}</span>
                  </div>
                </form>
              </BaseDialog>
              <ConfirmDialog open={showDeleteDialog.value}
                title={t('admin.errorPassthrough.deleteRule')}
                message={t('admin.errorPassthrough.deleteConfirm', { name: deletingRule.value?.name })}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                danger={true}
                onConfirm={confirmDelete}
                onClose={() => showDeleteDialog.value = false} />
            </BaseDialog>
    </>
  )
}
