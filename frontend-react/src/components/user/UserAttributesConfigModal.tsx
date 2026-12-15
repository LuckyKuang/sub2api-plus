/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/user/UserAttributesConfigModal.vue
import { useSetup, ref, reactive, watch, useI18n, vFor, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { UserAttributeDefinition, UserAttributeType, UserAttributeOption } from '@/types'
import { createStableObjectKeyResolver } from '@/utils/stableObjectKey'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { ConfirmDialog } from '@/components/common/overlay'

interface Emits {
  (e: 'close'): void
}

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserAttributesConfigModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const appStore = useAppStore()

    interface Props {
      show: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const attributeTypes: UserAttributeType[] = ['text', 'textarea', 'number', 'email', 'url', 'date', 'select', 'multi_select']

    const loading = ref(false)
    const saving = ref(false)
    const attributes = ref<UserAttributeDefinition[]>([])
    const showEditModal = ref(false)
    const showDeleteDialog = ref(false)
    const editingAttribute = ref<UserAttributeDefinition | null>(null)
    const deletingAttribute = ref<UserAttributeDefinition | null>(null)
    const getOptionKey = createStableObjectKeyResolver<UserAttributeOption>('user-attr-option')

    const form = reactive({
      key: '',
      name: '',
      type: 'text' as UserAttributeType,
      description: '',
      placeholder: '',
      required: false,
      enabled: true,
      options: [] as UserAttributeOption[]
    })

    const loadAttributes = async () => {
      loading.value = true
      try {
        attributes.value = await adminAPI.userAttributes.listDefinitions()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.users.attributes.failedToLoad'))
      } finally {
        loading.value = false
      }
    }

    const openCreateModal = () => {
      editingAttribute.value = null
      form.key = ''
      form.name = ''
      form.type = 'text'
      form.description = ''
      form.placeholder = ''
      form.required = false
      form.enabled = true
      form.options = []
      showEditModal.value = true
    }

    const openEditModal = (attr: UserAttributeDefinition) => {
      editingAttribute.value = attr
      form.key = attr.key
      form.name = attr.name
      form.type = attr.type
      form.description = attr.description || ''
      form.placeholder = attr.placeholder || ''
      form.required = attr.required
      form.enabled = attr.enabled
      form.options = attr.options ? attr.options.map((opt) => ({ ...opt })) : []
      showEditModal.value = true
    }

    const closeEditModal = () => {
      showEditModal.value = false
      editingAttribute.value = null
    }

    const addOption = () => {
      form.options.push({ value: '', label: '' })
    }

    const removeOption = (index: number) => {
      form.options.splice(index, 1)
    }

    const handleSave = async () => {
      if (!form.key.trim()) {
        appStore.showError(t('admin.users.attributes.keyRequired'))
        return
      }
      if (!form.name.trim()) {
        appStore.showError(t('admin.users.attributes.nameRequired'))
        return
      }
      if ((form.type === 'select' || form.type === 'multi_select') && form.options.length === 0) {
        appStore.showError(t('admin.users.attributes.optionsRequired'))
        return
      }
      saving.value = true
      try {
        const data = {
          key: form.key,
          name: form.name,
          type: form.type,
          description: form.description || undefined,
          placeholder: form.placeholder || undefined,
          required: form.required,
          enabled: form.enabled,
          options: (form.type === 'select' || form.type === 'multi_select') ? form.options : undefined
        }

        if (editingAttribute.value) {
          await adminAPI.userAttributes.updateDefinition(editingAttribute.value.id, data)
          appStore.showSuccess(t('admin.users.attributes.updated'))
        } else {
          await adminAPI.userAttributes.createDefinition(data)
          appStore.showSuccess(t('admin.users.attributes.created'))
        }

        closeEditModal()
        loadAttributes()
      } catch (error: any) {
        const msg = editingAttribute.value
          ? t('admin.users.attributes.failedToUpdate')
          : t('admin.users.attributes.failedToCreate')
        appStore.showError(error.response?.data?.detail || msg)
      } finally {
        saving.value = false
      }
    }

    const confirmDelete = (attr: UserAttributeDefinition) => {
      deletingAttribute.value = attr
      showDeleteDialog.value = true
    }

    const handleDelete = async () => {
      if (!deletingAttribute.value) return

      try {
        await adminAPI.userAttributes.deleteDefinition(deletingAttribute.value.id)
        appStore.showSuccess(t('admin.users.attributes.deleted'))
        showDeleteDialog.value = false
        deletingAttribute.value = null
        loadAttributes()
      } catch (error: any) {
        appStore.showError(error.response?.data?.detail || t('admin.users.attributes.failedToDelete'))
      }
    }

    watch(() => props.show, (isShow) => {
      if (isShow) {
        loadAttributes()
      }
    })

    return { t, emit, openCreateModal, openEditModal, confirmDelete, closeEditModal, handleSave, form, attributeTypes, getOptionKey, removeOption, addOption, handleDelete, loading, attributes, showEditModal, editingAttribute, saving, showDeleteDialog, deletingAttribute }
  }, props)
  const { t, emit, openCreateModal, openEditModal, confirmDelete, closeEditModal, handleSave, form, attributeTypes, getOptionKey, removeOption, addOption, handleDelete, loading, attributes, showEditModal, editingAttribute, saving, showDeleteDialog, deletingAttribute } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.attributes.title')}
              width="wide"
              onClose={($event: any) => emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={($event: any) => emit('close')}>{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm surface-muted">{t('admin.users.attributes.description')}</p>
                  <button className="btn btn-primary btn-sm" onClick={openCreateModal}>
                    <Icon className="mr-1.5" name="plus" size="sm" strokeWidth={2} />
                    {" "}
                    {t('admin.users.attributes.addAttribute')}
                  </button>
                </div>
                {loading.value ? <div className="flex justify-center py-12">
                    <svg className="h-8 w-8 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  </div> : attributes.value.length === 0 ? <div className="py-12 text-center">
                    <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1">
                      <path strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z"></path>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6z"></path>
                    </svg>
                    <p className="mt-2 text-sm surface-muted">{t('admin.users.attributes.noAttributes')}</p>
                    <p className="text-xs surface-muted">{t('admin.users.attributes.noAttributesHint')}</p>
                  </div> : <div className="max-h-96 space-y-2 overflow-y-auto">
                    {vFor(attributes.value, (attr) => (<div className="flex items-center gap-3 rounded-lg border border-[var(--surface-edge)] surface-inset p-3" key={attr.id}>
                        <div className="cursor-move hover:text-gray-600 dark:hover:text-gray-300 surface-muted"
                          title={t('admin.users.attributes.dragToReorder')}><Icon name="menu" size="md" /></div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                            <span className="font-medium text-gray-900 dark:text-white">{attr.name}</span>
                            <span className="rounded surface-inset px-1.5 py-0.5 font-mono text-xs surface-muted">{attr.key}</span>
                            {attr.required ? <span className="badge badge-danger text-xs">{t('admin.users.attributes.required')}</span> : null}
                            {!attr.enabled ? <span className="badge badge-gray text-xs">{t('common.disabled')}</span> : null}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs surface-muted">
                            <span className="badge badge-gray">{t(`admin.users.attributes.types.${attr.type}`)}</span>
                            {attr.description ? <span className="truncate">{attr.description}</span> : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button className="rounded-lg p-1.5 hover:surface-hover hover:text-primary-600 dark:hover:text-primary-400 surface-control surface-muted"
                            onClick={($event: any) => openEditModal(attr)}
                            title={t('common.edit')}><Icon name="edit" size="sm" /></button>
                          <button className="rounded-lg p-1.5 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                            onClick={($event: any) => confirmDelete(attr)}
                            title={t('common.delete')}><Icon name="trash" size="sm" /></button>
                        </div>
                      </div>))}
                  </div>}
              </div>
            </BaseDialog>
      <BaseDialog open={showEditModal.value}
              title={editingAttribute.value ? t('admin.users.attributes.editAttribute') : t('admin.users.attributes.addAttribute')}
              width="normal"
              onClose={closeEditModal}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={closeEditModal} type="button">{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="attribute-form" disabled={saving.value}>
                    {saving.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {saving.value ? t('common.saving') : (editingAttribute.value ? t('common.update') : t('common.create'))}
                  </button>
                </div></Fragment>}>
              <form className="space-y-4" id="attribute-form" onSubmit={($event: any) => { $event.preventDefault(); handleSave($event) }}>
                <div>
                  <label className="input-label">{t('admin.users.attributes.key')}</label>
                  <input className="input font-mono"
                    type="text"
                    required
                    pattern="^[a-zA-Z][a-zA-Z0-9_]*$"
                    placeholder={t('admin.users.attributes.keyHint')}
                    disabled={!!editingAttribute.value}
                    value={form.key ?? ''}
                    onChange={($event: any) => { form.key = $event.target.value }} />
                  <p className="input-hint">{t('admin.users.attributes.keyHint')}</p>
                </div>
                <div>
                  <label className="input-label">{t('admin.users.attributes.name')}</label>
                  <input className="input"
                    type="text"
                    required
                    placeholder={t('admin.users.attributes.nameHint')}
                    value={form.name ?? ''}
                    onChange={($event: any) => { form.name = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">{t('admin.users.attributes.type')}</label>
                  <Select options={attributeTypes.map(type => ({ value: type, label: t(`admin.users.attributes.types.${type}`) }))}
                    value={form.type}
                    onChange={(v: any) => { form.type = v }} />
                </div>
                {form.type === 'select' || form.type === 'multi_select' ? <div className="space-y-2">
                    <label className="input-label">{t('admin.users.attributes.options')}</label>
                    {vFor(form.options, (option, index) => (<div className="flex items-center gap-2" key={getOptionKey(option)}>
                        <input className="input flex-1 font-mono text-sm"
                          type="text"
                          placeholder={t('admin.users.attributes.optionValue')}
                          required
                          value={option.value ?? ''}
                          onChange={($event: any) => { option.value = $event.target.value }} />
                        <input className="input flex-1 text-sm"
                          type="text"
                          placeholder={t('admin.users.attributes.optionLabel')}
                          required
                          value={option.label ?? ''}
                          onChange={($event: any) => { option.label = $event.target.value }} />
                        <button className="rounded-lg p-1.5 hover:bg-red-50/25 hover:text-red-600 surface-control surface-muted"
                          type="button"
                          onClick={($event: any) => removeOption(index)}><Icon name="x" size="sm" strokeWidth={2} /></button>
                      </div>))}
                    <button className="btn btn-secondary btn-sm" type="button" onClick={addOption}>
                      <Icon className="mr-1" name="plus" size="sm" strokeWidth={2} />
                      {" "}
                      {t('admin.users.attributes.addOption')}
                    </button>
                  </div> : null}
                <div>
                  <label className="input-label">{t('admin.users.attributes.fieldDescription')}</label>
                  <input className="input"
                    type="text"
                    placeholder={t('admin.users.attributes.fieldDescriptionHint')}
                    value={form.description ?? ''}
                    onChange={($event: any) => { form.description = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">{t('admin.users.attributes.placeholder')}</label>
                  <input className="input"
                    type="text"
                    placeholder={t('admin.users.attributes.placeholderHint')}
                    value={form.placeholder ?? ''}
                    onChange={($event: any) => { form.placeholder = $event.target.value }} />
                </div>
                <div className="flex items-center gap-6">
                  <label className="flex items-center gap-2">
                    <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600"
                      type="checkbox"
                      checked={chkChecked(form.required, undefined, undefined)}
                      onChange={($event: any) => { form.required = chkNext(form.required, undefined, $event.target.checked, undefined, undefined) as any }} />
                    <span className="text-sm surface-muted">{t('admin.users.attributes.required')}</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600"
                      type="checkbox"
                      checked={chkChecked(form.enabled, undefined, undefined)}
                      onChange={($event: any) => { form.enabled = chkNext(form.enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                    <span className="text-sm surface-muted">{t('admin.users.attributes.enabled')}</span>
                  </label>
                </div>
              </form>
            </BaseDialog>
      <ConfirmDialog open={showDeleteDialog.value}
              title={t('admin.users.attributes.deleteAttribute')}
              message={t('admin.users.attributes.deleteConfirm', { name: deletingAttribute.value?.name })}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleDelete}
              onClose={($event: any) => showDeleteDialog.value = false} />
    </>
  )
}
