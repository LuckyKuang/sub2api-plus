import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import errorPassthroughAPI, { type CreateRuleRequest, type ErrorPassthroughRule } from '@/api/admin/errorPassthrough'
import { Dialog, ConfirmDialog } from '@/components/common/overlay'
import { Button, Checkbox, Input, Switch, Textarea } from '@/components/common/primitives'
import { DataTable, Panel } from './AdminUI'
import { ChoiceField, NumberField, StringListField } from './formControls'
import { useAdminMutation, useAdminQuery } from './hooks'

const platforms = ['anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'composite']
type RuleForm = CreateRuleRequest & Record<string, unknown>
const emptyForm = (): RuleForm => ({ name: '', description: null, enabled: true, priority: 0, error_codes: [], keywords: [], match_mode: 'any', platforms: [], passthrough_code: true, response_code: null, passthrough_body: true, custom_message: null, skip_monitoring: false })

export default function ErrorPassthroughRulesPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<ErrorPassthroughRule | null>(null)
  const [form, setForm] = useState<RuleForm>(emptyForm)
  const [showForm, setShowForm] = useState(false)
  const [errorCodes, setErrorCodes] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<ErrorPassthroughRule | null>(null)
  const rules = useAdminQuery(['admin-error-passthrough-rules'], errorPassthroughAPI.list, open)
  const save = useAdminMutation({ mutate: (value: RuleForm) => editing ? errorPassthroughAPI.update(editing.id, value) : errorPassthroughAPI.create(value), successMessage: t('adminConsole.errorPassthroughRuleSaved', { defaultValue: 'Error passthrough rule saved' }), onSuccess: () => { setShowForm(false); setEditing(null); setError('') } })
  const remove = useAdminMutation({ mutate: (id: number) => errorPassthroughAPI.delete(id), successMessage: t('adminConsole.errorPassthroughRuleDeleted', { defaultValue: 'Error passthrough rule deleted' }), onSuccess: () => setDeleting(null) })
  const toggle = useAdminMutation({ mutate: ({ rule, enabled }: { rule: ErrorPassthroughRule; enabled: boolean }) => errorPassthroughAPI.toggleEnabled(rule.id, enabled), successMessage: t('adminConsole.errorPassthroughRuleUpdated', { defaultValue: 'Error passthrough rule updated' }) })
  useEffect(() => { if (!open) { setShowForm(false); setEditing(null); setDeleting(null); setError('') } }, [open])
  const start = (rule: ErrorPassthroughRule | null) => { setEditing(rule); setForm(rule ? { ...rule } : emptyForm()); setErrorCodes(rule?.error_codes.join(', ') ?? ''); setError(''); setShowForm(true) }
  const update = (patch: Partial<RuleForm>) => setForm(current => ({ ...current, ...patch }))
  const submit = () => {
    const codes = errorCodes.split(/[,\s]+/).map(value => value.trim()).filter(Boolean).map(Number).filter(value => Number.isSafeInteger(value) && value > 0)
    const keywords = (form.keywords ?? []).map(value => value.trim()).filter(Boolean)
    if (!form.name?.trim()) { setError('Rule name is required'); return }
    if (!codes.length && !keywords.length) { setError('At least one error code or keyword is required'); return }
    if (!form.passthrough_code && (form.response_code == null || form.response_code < 100 || form.response_code > 599)) { setError('A custom response code must be between 100 and 599'); return }
    setError('')
    save.mutate({ ...form, name: form.name.trim(), description: form.description?.trim() || null, error_codes: codes, keywords, response_code: form.passthrough_code ? null : form.response_code, custom_message: form.passthrough_body ? null : form.custom_message?.trim() || null })
  }
  return <>
    <Dialog open={open} onClose={onClose} title={t('adminConsole.errorPassthroughRules', { defaultValue: 'Error passthrough rules' })} width="extra-wide">
      <div className="space-y-4">
        <Panel title={t('admin.ipAccessControl.rules.title', { defaultValue: 'Rules' })} description={t('adminConsole.lowerPriorityNumbersAreEvaluatedFirstConditions', { defaultValue: 'Lower priority numbers are evaluated first. Conditions and response behavior are sent together.' })} actions={<Button disabled={save.readOnly} onClick={() => start(null)}>{t('adminConsole.createRule', { defaultValue: 'Create rule' })}</Button>}>
          <DataTable rows={rules.data ?? []} loading={rules.isLoading} columns={[
            { key: 'name', header: t('common.name', { defaultValue: 'Name' }), render: row => row.name }, { key: 'priority', header: t('admin.groups.columns.priority', { defaultValue: 'Priority' }), render: row => row.priority },
            { key: 'conditions', header: t('admin.errorPassthrough.columns.conditions', { defaultValue: 'Conditions' }), render: row => <span>{row.error_codes.join(', ') || '—'} · {row.keywords.join(', ') || '—'} · {row.match_mode}</span> },
            { key: 'platforms', header: t('admin.errorPassthrough.columns.platforms', { defaultValue: 'Platforms' }), render: row => row.platforms.length ? row.platforms.join(', ') : 'All platforms' },
            { key: 'response', header: t('admin.scheduledTests.responseText', { defaultValue: 'Response' }), render: row => <span>{row.passthrough_code ? t('adminConsole.upstreamCode', { defaultValue: 'Upstream code' }) : row.response_code} · {row.passthrough_body ? t('adminConsole.upstreamBody', { defaultValue: 'Upstream body' }) : t('adminConsole.customBody', { defaultValue: 'Custom body' })}</span> },
            { key: 'enabled', header: t('common.enabled', { defaultValue: 'Enabled' }), render: row => <Switch label={`Enable ${row.name}`} checked={row.enabled} disabled={toggle.readOnly || toggle.isPending} onChange={enabled => toggle.mutate({ rule: row, enabled })} /> },
            { key: 'actions', header: '', render: row => <div className="flex gap-1"><Button size="sm" variant="secondary" disabled={save.readOnly} onClick={() => start(row)}>{t('common.edit', { defaultValue: 'Edit' })}</Button><Button size="sm" variant="ghost" disabled={save.readOnly} onClick={() => setDeleting(row)}>{t('common.delete', { defaultValue: 'Delete' })}</Button></div> },
          ]} />
          {rules.error && <p role="alert" className="text-red-600">{rules.error.message}</p>}
        </Panel>
        {showForm && <Panel title={editing ? `Edit ${editing.name}` : t('adminConsole.createErrorPassthroughRule', { defaultValue: 'Create error passthrough rule' })}>
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2"><Input label={t('common.name', { defaultValue: 'Name' })} required value={form.name} onChange={name => update({ name })} disabled={save.readOnly} /><NumberField label={t('admin.groups.columns.priority', { defaultValue: 'Priority' })} value={form.priority} onChange={priority => update({ priority: priority ?? 0 })} disabled={save.readOnly} /></div>
            <Textarea label={t('admin.users.attributes.fieldDescription', { defaultValue: 'Description' })} value={form.description ?? ''} onChange={description => update({ description })} disabled={save.readOnly} />
            <Input label={t('adminConsole.errorCodes', { defaultValue: 'Error codes' })} value={errorCodes} onChange={setErrorCodes} disabled={save.readOnly} hint={t('adminConsole.commaOrWhitespaceSeparatedPositiveHttpStatus', { defaultValue: 'Comma or whitespace separated positive HTTP status codes.' })} />
            <StringListField label={t('admin.accounts.tempUnschedulable.keywords', { defaultValue: 'Keywords' })} value={form.keywords} onChange={keywords => update({ keywords })} />
            <ChoiceField label={t('adminConsole.matchMode', { defaultValue: 'Match mode' })} value={form.match_mode ?? 'any'} onChange={match_mode => update({ match_mode: match_mode as RuleForm['match_mode'] })} options={[{ value: 'any', label: t('adminConsole.matchAnyCondition', { defaultValue: 'Match any condition' }) }, { value: 'all', label: t('adminConsole.matchAllConditions', { defaultValue: 'Match all conditions' }) }]} disabled={save.readOnly} />
            <fieldset><legend className="input-label mb-2">{t('adminConsole.platformsNoneMeansAll', { defaultValue: 'Platforms (none means all)' })}</legend><div className="grid gap-2 sm:grid-cols-3">{platforms.map(platform => <Checkbox key={platform} label={platform} checked={form.platforms?.includes(platform) ?? false} disabled={save.readOnly} onChange={checked => update({ platforms: checked ? [...(form.platforms ?? []), platform] : (form.platforms ?? []).filter(value => value !== platform) })} />)}</div></fieldset>
            <div className="grid gap-4 md:grid-cols-2">
              <fieldset className="space-y-3 rounded-lg surface-inset p-3"><legend className="input-label">{t('adminConsole.statusCode', { defaultValue: 'Status code' })}</legend><div className="flex items-center gap-2"><Switch label={t('adminConsole.passthroughStatusCode', { defaultValue: 'Passthrough status code' })} checked={!!form.passthrough_code} onChange={passthrough_code => update({ passthrough_code })} disabled={save.readOnly} />{t('adminConsole.passthroughUpstreamCode', { defaultValue: 'Passthrough upstream code' })}</div>{!form.passthrough_code && <NumberField label={t('adminConsole.customResponseCode', { defaultValue: 'Custom response code' })} value={form.response_code} nullable min={100} max={599} onChange={response_code => update({ response_code })} disabled={save.readOnly} />}</fieldset>
              <fieldset className="space-y-3 rounded-lg surface-inset p-3"><legend className="input-label">{t('adminConsole.responseBody', { defaultValue: 'Response body' })}</legend><div className="flex items-center gap-2"><Switch label={t('adminConsole.passthroughResponseBody', { defaultValue: 'Passthrough response body' })} checked={!!form.passthrough_body} onChange={passthrough_body => update({ passthrough_body })} disabled={save.readOnly} />{t('adminConsole.passthroughUpstreamBody', { defaultValue: 'Passthrough upstream body' })}</div>{!form.passthrough_body && <Textarea label={t('admin.settings.gatewayForwarding.codexErrorMessages.customText', { defaultValue: 'Custom message' })} value={form.custom_message ?? ''} onChange={custom_message => update({ custom_message })} disabled={save.readOnly} />}</fieldset>
            </div>
            <div className="flex flex-wrap gap-5"><div className="flex items-center gap-2"><Switch label={t('admin.errorPassthrough.form.skipMonitoring', { defaultValue: 'Skip monitoring' })} checked={!!form.skip_monitoring} onChange={skip_monitoring => update({ skip_monitoring })} disabled={save.readOnly} />{t('admin.errorPassthrough.form.skipMonitoring', { defaultValue: 'Skip monitoring' })}</div><div className="flex items-center gap-2"><Switch label={t('adminConsole.ruleEnabled', { defaultValue: 'Rule enabled' })} checked={!!form.enabled} onChange={enabled => update({ enabled })} disabled={save.readOnly} />{t('common.enabled', { defaultValue: 'Enabled' })}</div></div>
            {error && <p role="alert" className="text-red-600">{error}</p>}{save.error && <p role="alert" className="text-red-600">{save.error.message}</p>}
            <div className="flex justify-end gap-2"><Button variant="secondary" disabled={save.isPending} onClick={() => setShowForm(false)}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button><Button loading={save.isPending} disabled={save.readOnly} onClick={submit}>{t('adminConsole.saveRule', { defaultValue: 'Save rule' })}</Button></div>
          </div>
        </Panel>}
      </div>
    </Dialog>
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={t('adminConsole.deleteErrorPassthroughRule', { defaultValue: 'Delete error passthrough rule' })} message={`Delete ${deleting?.name ?? 'rule'}?`} danger confirmText="Delete" loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting.id)} />
  </>
}
