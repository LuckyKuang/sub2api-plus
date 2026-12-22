import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import groupsAPI from '@/api/admin/groups'
import type { CompositeModelRoute, CompositeModelRouteInput, CompositeRouteEndpoint, CompositeRouteMatchType, GroupPlatform } from '@/types'
import { ConfirmDialog } from '@/components/common/overlay'
import { Button, Input, Switch, Textarea } from '@/components/common/primitives'
import { DataTable, StatusBadge } from './AdminUI'
import { ChoiceField, NumberField } from './formControls'
import { JsonBlock, useAdminMutation, useAdminQuery, useAssistance } from './hooks'

const routePlatforms = ['anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go'] as const
const endpoints: CompositeRouteEndpoint[] = ['any', 'messages', 'count_tokens', 'responses', 'chat_completions', 'embeddings', 'images', 'gemini']
const emptyRoute = (): CompositeModelRouteInput => ({ public_model: '', match_type: 'exact', target_platform: 'anthropic', upstream_model: '', endpoint: 'any', priority: 0, enabled: true, notes: '' })

export function CompositeRoutesPanel({ groupId }: { groupId: number | null }) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const [editing, setEditing] = useState<CompositeModelRoute | null>(null)
  const [form, setForm] = useState<CompositeModelRouteInput>(emptyRoute)
  const [showForm, setShowForm] = useState(false)
  const [deleting, setDeleting] = useState<CompositeModelRoute | null>(null)
  const [previewModel, setPreviewModel] = useState('')
  const [previewEndpoint, setPreviewEndpoint] = useState<CompositeRouteEndpoint>('any')
  const routes = useAdminQuery(['admin-composite-routes', groupId], () => groupsAPI.listCompositeRoutes(groupId!), groupId != null)
  useEffect(() => { setShowForm(false); setEditing(null); setDeleting(null) }, [groupId])
  const save = useAdminMutation({ mutate: (value: CompositeModelRouteInput) => editing ? groupsAPI.updateCompositeRoute(groupId!, editing.id, value) : groupsAPI.createCompositeRoute(groupId!, value), successMessage: t('adminConsole.compositeRouteSaved', { defaultValue: 'Composite route saved' }), onSuccess: () => { setShowForm(false); setEditing(null) } })
  const remove = useAdminMutation({ mutate: (route: CompositeModelRoute) => groupsAPI.deleteCompositeRoute(groupId!, route.id), successMessage: t('admin.groups.compositeRoutes.routeDeleted', { defaultValue: 'Composite route deleted' }), onSuccess: () => setDeleting(null) })
  const preview = useAdminMutation({ mutate: (value: { model: string; endpoint: CompositeRouteEndpoint }) => groupsAPI.previewCompositeRoute(groupId!, value), successMessage: t('adminConsole.routePreviewLoaded', { defaultValue: 'Route preview loaded' }) })
  const start = (route: CompositeModelRoute | null) => { setEditing(route); setForm(route ? { ...route } : emptyRoute()); setShowForm(true) }
  const update = (patch: Partial<CompositeModelRouteInput>) => setForm(current => ({ ...current, ...patch }))
  const submit = () => {
    if (!form.public_model.trim()) return
    save.mutate({ ...form, public_model: form.public_model.trim(), upstream_model: form.upstream_model?.trim() || undefined, notes: form.notes?.trim() || '' })
  }
  return <div className="space-y-4">
    <DataTable rows={routes.data ?? []} loading={routes.isLoading} rowKey={row => row.id} columns={[
      { key: 'public', header: t('adminConsole.publicModel', { defaultValue: 'Public model' }), render: row => row.public_model }, { key: 'match', header: t('admin.groups.compositeRoutes.matchType', { defaultValue: 'Match' }), render: row => row.match_type },
      { key: 'target', header: t('admin.groups.compositeRoutes.target', { defaultValue: 'Target' }), render: row => `${row.target_platform}:${row.upstream_model || row.public_model}` }, { key: 'endpoint', header: t('admin.backup.s3.endpoint', { defaultValue: 'Endpoint' }), render: row => row.endpoint },
      { key: 'priority', header: t('admin.groups.columns.priority', { defaultValue: 'Priority' }), render: row => row.priority }, { key: 'status', header: t('common.status', { defaultValue: 'Status' }), render: row => <StatusBadge status={row.enabled ? 'active' : 'inactive'} /> },
      { key: 'actions', header: '', render: row => <div className="flex gap-1"><Button size="sm" variant="secondary" disabled={readOnly} onClick={() => start(row)}>{t('common.edit', { defaultValue: 'Edit' })}</Button><Button size="sm" variant="ghost" disabled={readOnly} onClick={() => setDeleting(row)}>{t('common.delete', { defaultValue: 'Delete' })}</Button></div> },
    ]} />
    {routes.error && <p role="alert" className="text-red-600">{routes.error.message}</p>}
    {!routes.isLoading && !routes.data?.length && !showForm && !routes.error && <p className="surface-muted">{t('adminConsole.noCompositeRoutesConfigured', { defaultValue: 'No composite routes configured.' })}</p>}
    {!showForm ? <Button disabled={readOnly || groupId == null} onClick={() => start(null)}>{t('adminConsole.addRoute', { defaultValue: 'Add route' })}</Button> : <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4">
      <h3 className="font-medium">{editing ? t('adminConsole.editCompositeRoute', { defaultValue: 'Edit composite route' }) : t('adminConsole.addCompositeRoute', { defaultValue: 'Add composite route' })}</h3>
      <div className="grid gap-3 md:grid-cols-2"><Input label={t('adminConsole.publicModel', { defaultValue: 'Public model' })} value={form.public_model} onChange={public_model => update({ public_model })} disabled={readOnly} /><ChoiceField label={t('adminConsole.matchType', { defaultValue: 'Match type' })} value={form.match_type} onChange={match_type => update({ match_type: match_type as CompositeRouteMatchType })} options={[{ value: 'exact', label: t('admin.groups.form.reasoningEffortMatchExact', { defaultValue: 'Exact' }) }, { value: 'prefix', label: t('admin.groups.form.reasoningEffortMatchPrefix', { defaultValue: 'Prefix' }) }]} disabled={readOnly} /><ChoiceField label={t('adminConsole.targetPlatform', { defaultValue: 'Target platform' })} value={form.target_platform} onChange={target_platform => update({ target_platform: target_platform as Exclude<GroupPlatform, 'composite'> })} options={routePlatforms.map(value => ({ value, label: value }))} disabled={readOnly} /><ChoiceField label={t('admin.backup.s3.endpoint', { defaultValue: 'Endpoint' })} value={form.endpoint} onChange={endpoint => update({ endpoint: endpoint as CompositeRouteEndpoint })} options={endpoints.map(value => ({ value, label: value }))} disabled={readOnly} /><Input label={t('admin.availableChannels.billingSource.upstream', { defaultValue: 'Upstream model' })} value={form.upstream_model ?? ''} onChange={upstream_model => update({ upstream_model })} disabled={readOnly} hint={t('adminConsole.blankUsesThePublicModel', { defaultValue: 'Blank uses the public model.' })} /><NumberField label={t('admin.groups.columns.priority', { defaultValue: 'Priority' })} value={form.priority} onChange={priority => update({ priority: priority ?? 0 })} disabled={readOnly} /></div>
      <Textarea label={t('admin.users.notes', { defaultValue: 'Notes' })} value={form.notes ?? ''} onChange={notes => update({ notes })} disabled={readOnly} />
      <div className="flex items-center gap-2"><Switch label={t('adminConsole.routeEnabled', { defaultValue: 'Route enabled' })} checked={form.enabled !== false} onChange={enabled => update({ enabled })} disabled={readOnly} />{t('common.enabled', { defaultValue: 'Enabled' })}</div>
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={save.isPending} onClick={() => setShowForm(false)}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button><Button loading={save.isPending} disabled={readOnly || !form.public_model.trim()} onClick={submit}>{t('adminConsole.saveRoute', { defaultValue: 'Save route' })}</Button></div>
    </section>}
    <section className="space-y-3 rounded-lg surface-inset p-3"><h3 className="font-medium">{t('adminConsole.previewRoutingDecision', { defaultValue: 'Preview routing decision' })}</h3><div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end"><Input label={t('adminConsole.previewModel', { defaultValue: 'Preview model' })} value={previewModel} onChange={setPreviewModel} /><ChoiceField label={t('adminConsole.previewEndpoint', { defaultValue: 'Preview endpoint' })} value={previewEndpoint} onChange={value => setPreviewEndpoint(value as CompositeRouteEndpoint)} options={endpoints.map(value => ({ value, label: value }))} /><Button variant="secondary" loading={preview.isPending} disabled={readOnly || groupId == null || !previewModel.trim()} onClick={() => preview.mutate({ model: previewModel.trim(), endpoint: previewEndpoint })}>{t('admin.groups.compositeRoutes.preview', { defaultValue: 'Preview' })}</Button></div>{preview.data && <JsonBlock value={preview.data} />}{preview.error && <p role="alert" className="text-red-600">{preview.error.message}</p>}</section>
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={t('adminConsole.deleteCompositeRoute', { defaultValue: 'Delete composite route' })} message={`Delete route ${deleting?.public_model ?? ''}?`} danger confirmText="Delete" loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting)} />
  </div>
}
