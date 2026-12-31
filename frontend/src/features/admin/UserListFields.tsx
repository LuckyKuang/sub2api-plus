import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import attributesAPI from '@/api/admin/userAttributes'
import usersAPI from '@/api/admin/users'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Button, Checkbox, Input } from '@/components/common/primitives'
import type { AdminUser, UserAttributeDefinition, CreateUserAttributeRequest, UserAttributeType } from '@/types'
import { platformLabel } from '@/utils/platformColors'
import { formatCurrency } from '@/utils/format'
import { useAdminMutation, useAdminQuery } from './hooks'
import { Select } from './AdminUI'

export function formatAttribute(attr: UserAttributeDefinition, value?: string) {
  if (!value) return '-'
  const label = (raw: string) => attr.options?.find(option => option.value === raw)?.label ?? raw
  if (attr.type === 'multi_select') {
    try {
      const items = JSON.parse(value)
      if (Array.isArray(items)) return items.map(item => label(String(item))).join(', ')
    } catch { return value }
  }
  return attr.type === 'select' ? label(value) : value
}

export function QuotaCell({ user }: { user: AdminUser }) {
  const quotas = useAdminQuery(['admin-user-quotas', user.id], () => usersAPI.getPlatformQuotas(user.id))
  const items = quotas.data?.platform_quotas
  if (!Array.isArray(items) || !items.length) return '—'
  return <div>{items.map(item => <div key={item.platform}>{platformLabel(item.platform)} {(['daily','weekly','monthly'] as const).map(period =>
    item[`${period}_limit_usd`] == null ? null : <span className="ml-2" key={period}>{formatCurrency(item[`${period}_usage_usd`])}/{formatCurrency(item[`${period}_limit_usd`])}</span>)}</div>)}</div>
}

type Draft = CreateUserAttributeRequest & { id?: number }
const types: UserAttributeType[] = ['text','textarea','number','email','url','date','select','multi_select']
export function AttributeDialog({ definitions, error, onClose, onChange }: {
  definitions: UserAttributeDefinition[]; error: Error | null; onClose: () => void; onChange: () => void
}) {
  const { t } = useTranslation()
  const label = (name:string) => t('admin.users.attributes.' + name)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deleting, setDeleting] = useState<UserAttributeDefinition | null>(null)
  const save = useAdminMutation({
    mutate: ({ id, ...input }: Draft) => id ? attributesAPI.updateDefinition(id, input) : attributesAPI.createDefinition(input),
    onSuccess: () => { setDraft(null); onChange() },
  })
  const remove = useAdminMutation({ mutate: (id:number) => attributesAPI.deleteDefinition(id), onSuccess: () => { setDeleting(null); onChange() } })
  const options = draft?.options ?? []
  const choice = draft?.type === 'select' || draft?.type === 'multi_select'
  return <>
    <Dialog open onClose={onClose} title={label('title')} width="wide">
      {error && <p role="alert">{label('failedToLoad')}</p>}
      {!draft ? <div className="modal-section">
        <p className="surface-muted">{label('description')}</p>
        <Button onClick={() => setDraft({ key:'',name:'',type:'text',enabled:true })}>{label('addAttribute')}</Button>
        {!definitions.length && !error && <p>{label('noAttributes')}</p>}
        {definitions.map(({id,key,name,type,enabled,required,description,placeholder,options}) =>
          <div key={id} className="flex items-center gap-2">
            <span className="mr-auto">{name} · {label('types.'+type)}</span>
            <button className="table-action" onClick={() => setDraft({id,key,name,type,enabled,required,description,placeholder,options})}>{t('common.edit')}</button>
            <button className="table-action" onClick={() => setDeleting(definitions.find(attr => attr.id === id) ?? null)}>{t('common.delete')}</button>
          </div>)}
      </div> : <form className="modal-section" onSubmit={event => { event.preventDefault(); save.mutate({ ...draft, options:choice ? options : [] }) }}>
        <Input required pattern="[A-Za-z0-9_]+" label={label('key')} value={draft.key} onChange={key => setDraft({...draft,key})} />
        <Input required label={label('name')} value={draft.name} onChange={name => setDraft({...draft,name})} />
        <Select label={label('type')} value={draft.type} options={types.map(value => ({value,label:label('types.'+value)}))} onChange={value => { if (value) setDraft({...draft,type:value as UserAttributeType}) }} />
        {choice && <><Button variant="secondary" onClick={() => setDraft({...draft,options:[...options,{value:'',label:''}]})}>{label('addOption')}</Button>
          {options.map((item,i) => <div className="flex gap-2" key={i}>{(['value','label'] as const).map(field =>
            <Input key={field} required label={label(field === 'value' ? 'optionValue':'optionLabel')} value={item[field]} onChange={v => setDraft({...draft,options:options.map((entry,j) => i === j ? {...entry,[field]:v} : entry)})} />)}
            <Button variant="secondary" onClick={() => setDraft({...draft,options:options.filter((_,j) => i !== j)})}>{t('common.remove')}</Button></div>)}</>}
        <Input label={label('fieldDescription')} value={draft.description ?? ''} onChange={description => setDraft({...draft,description})} />
        <Input label={label('placeholder')} value={draft.placeholder ?? ''} onChange={placeholder => setDraft({...draft,placeholder})} />
        <Checkbox label={label('required')} checked={!!draft.required} onChange={required => setDraft({...draft,required})} />
        <Checkbox label={label('enabled')} checked={!!draft.enabled} onChange={enabled => setDraft({...draft,enabled})} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={choice && !options.length} loading={save.isPending}>{t('common.save')}</Button></div>
      </form>}
    </Dialog>
    <ConfirmDialog danger open={!!deleting} title={label('deleteAttribute')} message={t('admin.users.attributes.deleteConfirm',{name:deleting?.name})}
      confirmText={t('common.delete')} cancelText={t('common.cancel')} onClose={() => setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting.id)} loading={remove.isPending} />
  </>
}
