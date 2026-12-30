/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { UserAttributeDefinition, UserAttributeType, UserAttributeOption } from '@/types'
import { createStableObjectKeyResolver } from '@/utils/stableObjectKey'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { ConfirmDialog } from '@/components/common/overlay'

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface AttributeForm {
  key: string
  name: string
  type: UserAttributeType
  description: string
  placeholder: string
  required: boolean
  enabled: boolean
  options: UserAttributeOption[]
}

const emptyForm = (): AttributeForm => ({
  key: '',
  name: '',
  type: 'text',
  description: '',
  placeholder: '',
  required: false,
  enabled: true,
  options: []
})

export default function UserAttributesConfigModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const attributeTypes: UserAttributeType[] = ['text', 'textarea', 'number', 'email', 'url', 'date', 'select', 'multi_select']

  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attributes, setAttributes] = useState<UserAttributeDefinition[]>([])
  const [showEditModal, setShowEditModal] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [editingAttribute, setEditingAttribute] = useState<UserAttributeDefinition | null>(null)
  const [deletingAttribute, setDeletingAttribute] = useState<UserAttributeDefinition | null>(null)
  const [form, setForm] = useState<AttributeForm>(emptyForm)
  const optionKeyResolver = useRef<((item: UserAttributeOption) => string) | null>(null)
  if (!optionKeyResolver.current) {
    optionKeyResolver.current = createStableObjectKeyResolver<UserAttributeOption>('user-attr-option')
  }
  const getOptionKey = optionKeyResolver.current

  const loadAttributes = async () => {
    setLoading(true)
    try {
      setAttributes(await adminAPI.userAttributes.listDefinitions())
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.users.attributes.failedToLoad'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (props.show) void loadAttributes()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const openCreateModal = () => {
    setEditingAttribute(null)
    setForm(emptyForm())
    setShowEditModal(true)
  }

  const openEditModal = (attr: UserAttributeDefinition) => {
    setEditingAttribute(attr)
    setForm({
      key: attr.key,
      name: attr.name,
      type: attr.type,
      description: attr.description || '',
      placeholder: attr.placeholder || '',
      required: attr.required,
      enabled: attr.enabled,
      options: attr.options ? attr.options.map((opt) => ({ ...opt })) : []
    })
    setShowEditModal(true)
  }

  const closeEditModal = () => {
    setShowEditModal(false)
    setEditingAttribute(null)
  }

  const addOption = () => {
    setForm(prev => ({ ...prev, options: [...prev.options, { value: '', label: '' }] }))
  }

  const removeOption = (index: number) => {
    setForm(prev => ({ ...prev, options: prev.options.filter((_, i) => i !== index) }))
  }

  const handleSave = async () => {
    if (!form.key.trim()) {
      useAppStore.getState().showError(t('admin.users.attributes.keyRequired'))
      return
    }
    if (!form.name.trim()) {
      useAppStore.getState().showError(t('admin.users.attributes.nameRequired'))
      return
    }
    if ((form.type === 'select' || form.type === 'multi_select') && form.options.length === 0) {
      useAppStore.getState().showError(t('admin.users.attributes.optionsRequired'))
      return
    }
    setSaving(true)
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

      if (editingAttribute) {
        await adminAPI.userAttributes.updateDefinition(editingAttribute.id, data)
        useAppStore.getState().showSuccess(t('admin.users.attributes.updated'))
      } else {
        await adminAPI.userAttributes.createDefinition(data)
        useAppStore.getState().showSuccess(t('admin.users.attributes.created'))
      }

      closeEditModal()
      void loadAttributes()
    } catch (error: any) {
      const msg = editingAttribute
        ? t('admin.users.attributes.failedToUpdate')
        : t('admin.users.attributes.failedToCreate')
      useAppStore.getState().showError(error.response?.data?.detail || msg)
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = (attr: UserAttributeDefinition) => {
    setDeletingAttribute(attr)
    setShowDeleteDialog(true)
  }

  const handleDelete = async () => {
    if (!deletingAttribute) return

    try {
      await adminAPI.userAttributes.deleteDefinition(deletingAttribute.id)
      useAppStore.getState().showSuccess(t('admin.users.attributes.deleted'))
      setShowDeleteDialog(false)
      setDeletingAttribute(null)
      void loadAttributes()
    } catch (error: any) {
      useAppStore.getState().showError(error.response?.data?.detail || t('admin.users.attributes.failedToDelete'))
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.users.attributes.title')}
        width="wide"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex justify-end">
          <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.close')}</button>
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
          {loading ? <div className="flex justify-center py-12">
            <svg className="h-8 w-8 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          </div> : attributes.length === 0 ? <div className="py-12 text-center">
            <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1">
              <path strokeLinecap="round"
                strokeLinejoin="round"
                d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z"></path>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6z"></path>
            </svg>
            <p className="mt-2 text-sm surface-muted">{t('admin.users.attributes.noAttributes')}</p>
            <p className="text-xs surface-muted">{t('admin.users.attributes.noAttributesHint')}</p>
          </div> : <div className="max-h-96 space-y-2 overflow-y-auto">
            {attributes.map((attr) => (<div className="flex items-center gap-3 rounded-lg border border-[var(--surface-edge)] surface-inset p-3" key={attr.id}>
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
                  onClick={() => openEditModal(attr)}
                  title={t('common.edit')}><Icon name="edit" size="sm" /></button>
                <button className="rounded-lg p-1.5 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                  onClick={() => confirmDelete(attr)}
                  title={t('common.delete')}><Icon name="trash" size="sm" /></button>
              </div>
            </div>))}
          </div>}
        </div>
      </BaseDialog>
      <BaseDialog open={showEditModal}
        title={editingAttribute ? t('admin.users.attributes.editAttribute') : t('admin.users.attributes.addAttribute')}
        width="normal"
        onClose={closeEditModal}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" onClick={closeEditModal} type="button">{t('common.cancel')}</button>
          <button className="btn btn-primary" type="submit" form="attribute-form" disabled={saving}>
            {saving ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg> : null}
            {saving ? t('common.saving') : (editingAttribute ? t('common.update') : t('common.create'))}
          </button>
        </div></Fragment>}>
        <form className="space-y-4" id="attribute-form" onSubmit={event => { event.preventDefault(); handleSave() }}>
          <div>
            <label className="input-label">{t('admin.users.attributes.key')}</label>
            <input className="input font-mono"
              type="text"
              required
              pattern="^[a-zA-Z][a-zA-Z0-9_]*$"
              placeholder={t('admin.users.attributes.keyHint')}
              disabled={!!editingAttribute}
              value={form.key ?? ''}
              onChange={($event: any) => { const key = $event.target.value; setForm(prev => ({ ...prev, key })) }} />
            <p className="input-hint">{t('admin.users.attributes.keyHint')}</p>
          </div>
          <div>
            <label className="input-label">{t('admin.users.attributes.name')}</label>
            <input className="input"
              type="text"
              required
              placeholder={t('admin.users.attributes.nameHint')}
              value={form.name ?? ''}
              onChange={($event: any) => { const name = $event.target.value; setForm(prev => ({ ...prev, name })) }} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.attributes.type')}</label>
            <Select options={attributeTypes.map(type => ({ value: type, label: t(`admin.users.attributes.types.${type}`) }))}
              value={form.type}
              onChange={v => { const type = v as UserAttributeType; setForm(prev => ({ ...prev, type })) }} />
          </div>
          {form.type === 'select' || form.type === 'multi_select' ? <div className="space-y-2">
            <label className="input-label">{t('admin.users.attributes.options')}</label>
            {form.options.map((option, index) => (<div className="flex items-center gap-2" key={getOptionKey(option)}>
              <input className="input flex-1 font-mono text-sm"
                type="text"
                placeholder={t('admin.users.attributes.optionValue')}
                required
                value={option.value ?? ''}
                onChange={($event: any) => { option.value = $event.target.value; setForm(prev => ({ ...prev, options: [...prev.options] })) }} />
              <input className="input flex-1 text-sm"
                type="text"
                placeholder={t('admin.users.attributes.optionLabel')}
                required
                value={option.label ?? ''}
                onChange={($event: any) => { option.label = $event.target.value; setForm(prev => ({ ...prev, options: [...prev.options] })) }} />
              <button className="rounded-lg p-1.5 hover:bg-red-50/25 hover:text-red-600 surface-control surface-muted"
                type="button"
                onClick={() => removeOption(index)}><Icon name="x" size="sm" strokeWidth={2} /></button>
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
              onChange={($event: any) => { const description = $event.target.value; setForm(prev => ({ ...prev, description })) }} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.attributes.placeholder')}</label>
            <input className="input"
              type="text"
              placeholder={t('admin.users.attributes.placeholderHint')}
              value={form.placeholder ?? ''}
              onChange={($event: any) => { const placeholder = $event.target.value; setForm(prev => ({ ...prev, placeholder })) }} />
          </div>
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2">
              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600"
                type="checkbox"
                checked={form.required}
                onChange={($event: any) => { const required = $event.target.checked; setForm(prev => ({ ...prev, required })) }} />
              <span className="text-sm surface-muted">{t('admin.users.attributes.required')}</span>
            </label>
            <label className="flex items-center gap-2">
              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600"
                type="checkbox"
                checked={form.enabled}
                onChange={($event: any) => { const enabled = $event.target.checked; setForm(prev => ({ ...prev, enabled })) }} />
              <span className="text-sm surface-muted">{t('admin.users.attributes.enabled')}</span>
            </label>
          </div>
        </form>
      </BaseDialog>
      <ConfirmDialog open={showDeleteDialog}
        title={t('admin.users.attributes.deleteAttribute')}
        message={t('admin.users.attributes.deleteConfirm', { name: deletingAttribute?.name })}
        confirmText={t('common.delete')}
        cancelText={t('common.cancel')}
        danger={true}
        onConfirm={() => handleDelete()}
        onClose={() => setShowDeleteDialog(false)} />
    </>
  )
}
