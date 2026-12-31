import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { searchUsers, type SimpleUser } from '@/api/admin/usage'
import { getById } from '@/api/admin/users'
import type { OpenAIFastPolicyRule } from '@/api/admin/settings'
import { Button, Input } from '@/components/common/primitives'
import { Select } from '../controls'

const actions = ['pass', 'filter', 'block', 'force_priority'] as const
const tiers = ['all', 'priority', 'flex', 'ultrafast', 'missing'] as const
const scopes = ['all', 'oauth', 'apikey', 'bedrock'] as const
const options = (values: readonly string[]) => values.map(value => ({ value, label: value }))

function UserSelector({ value, onChange, prefix }: { value: number[]; onChange: (value: number[]) => void; prefix: string }) {
  const { t } = useTranslation()
  const [results, setResults] = useState<SimpleUser[]>([])
  const [loading, setLoading] = useState(false)
  const [labels, setLabels] = useState<Record<number, SimpleUser>>({})
  const sequence = useRef(0)
  const selected = [...new Set(value.filter(id => Number.isInteger(id) && id > 0))]
  const search = useCallback(async (text: string) => {
    const current = ++sequence.current
    setLoading(true)
    try { const users = await searchUsers(text); if (sequence.current === current) setResults(users) }
    catch { if (sequence.current === current) setResults([]) }
    finally { if (sequence.current === current) setLoading(false) }
  }, [])
  useEffect(() => () => { sequence.current++ }, [])
  useEffect(() => {
    let active = true
    const missing = selected.filter(id => !labels[id])
    if (missing.length === 0) return
    void Promise.all(missing.map(async id => { try { const user = await getById(id, true); return { id: user.id, email: user.email, deleted: Boolean(user.deleted_at) } satisfies SimpleUser } catch { return null } })).then(users => {
      if (!active) return
      setLabels(previous => ({ ...previous, ...Object.fromEntries(users.filter((user): user is SimpleUser => user !== null && selected.includes(user.id)).map(user => [user.id, user])) }))
    })
    return () => { active = false }
    // Hydration is per selected ID, not per label refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.join(',')])
  const label = (id: number) => labels[id]?.email ?? t('admin.settings.openaiFastPolicy.userIdFallback', { id })
  return <div className="space-y-2" data-testid={`${prefix}-user-selector`}>
    {selected.map(id => <span key={id} className="inline-flex max-w-full items-center gap-2 rounded-md surface-inset px-2.5 py-1.5 text-xs"><span className="truncate" title={label(id)}>{label(id)}</span><span className="surface-muted">#{id}</span>{labels[id]?.deleted && <span className="surface-muted">{t('admin.settings.openaiFastPolicy.userDeleted')}</span>}<Button size="sm" variant="ghost" aria-label={t('admin.settings.openaiFastPolicy.removeUser')} onClick={() => onChange(selected.filter(item => item !== id))}>×</Button></span>)}
    <Select value={null} options={results.filter(user => !selected.includes(user.id)).sort((a, b) => Number(a.deleted) - Number(b.deleted)).map(user => ({ value: user.id, label: `${user.email}${user.deleted ? ` · ${t('admin.settings.openaiFastPolicy.userDeleted')}` : ''} · #${user.id}` }))} remote searchable loading={loading} placeholder={t('admin.settings.openaiFastPolicy.userSearchPlaceholder')} searchPlaceholder={t('admin.settings.openaiFastPolicy.userSearchPlaceholder')} emptyText={t('admin.settings.openaiFastPolicy.userSearchEmpty')} onSearch={next => { if (next.trim()) void search(next); else { sequence.current++; setResults([]); setLoading(false) } }} onChange={id => { if (id !== null) { setLabels(previous => ({ ...previous, [Number(id)]: results.find(user => user.id === id) ?? previous[Number(id)] })); onChange([...selected, Number(id)]) } setResults([]) }} />
  </div>
}

export default function OpenAIFastPolicySettings({ value, onChange }: { value: { rules: OpenAIFastPolicyRule[] } & Record<string, unknown>; onChange: (value: { rules: OpenAIFastPolicyRule[] } & Record<string, unknown>) => void }) {
  const { t } = useTranslation()
  const rules = value.rules ?? []
  const update = (index: number, patch: Partial<OpenAIFastPolicyRule>) => onChange({ ...value, rules: rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule) })
  return <section className="card workspace-shell" data-testid="openai-fast-policy-settings"><div className="section-head"><div className="card-header-stack"><h2 className="text-lg font-semibold">{t('admin.settings.openaiFastPolicy.title')}</h2><p className="text-sm surface-muted">{t('admin.settings.openaiFastPolicy.description')}</p></div></div><div className="section-body space-y-4">
    {rules.length === 0 && <p className="rounded-lg border border-dashed border-[var(--surface-edge)] p-6 text-center text-sm surface-muted">{t('admin.settings.openaiFastPolicy.empty')}</p>}
    {rules.map((rule, index) => {
      const hasModels = Boolean(rule.model_whitelist?.length)
      return <article key={index} className="surface-subcard space-y-4 p-4" data-testid={`openai-fast-policy-rule-${index}`}>
        <div className="flex items-center justify-between"><h3 className="text-sm font-medium">{t('admin.settings.openaiFastPolicy.ruleHeader', { index: index + 1 })}</h3><Button variant="ghost" aria-label={t('admin.settings.openaiFastPolicy.removeRule')} onClick={() => onChange({ ...value, rules: rules.filter((_, i) => i !== index) })}>×</Button></div>
        <p className="text-xs surface-muted" data-testid={`openai-fast-policy-summary-${index}`}>{t(hasModels ? 'admin.settings.openaiFastPolicy.summaryTargetModels' : 'admin.settings.openaiFastPolicy.summaryAllModels')} → {rule.action}{hasModels ? ` · ${t('admin.settings.openaiFastPolicy.summaryOtherModels')} → ${rule.fallback_action ?? 'pass'}` : ''}</p>
        <div className="grid gap-3 md:grid-cols-3"><Select label={t('admin.settings.openaiFastPolicy.serviceTier')} value={rule.service_tier} options={options(tiers)} onChange={service_tier => update(index, { service_tier: String(service_tier) as OpenAIFastPolicyRule['service_tier'] })} /><Select label={t('admin.settings.openaiFastPolicy.action')} value={rule.action} options={options(actions)} onChange={action => update(index, { action: String(action) as OpenAIFastPolicyRule['action'] })} /><Select label={t('admin.settings.openaiFastPolicy.scope')} value={rule.scope} options={options(scopes)} onChange={scope => update(index, { scope: String(scope) as OpenAIFastPolicyRule['scope'] })} /></div>
        <div><p className="input-label">{t('admin.settings.openaiFastPolicy.userIds')}</p><p className="mb-2 text-xs surface-muted">{t('admin.settings.openaiFastPolicy.userIdsHint')}</p><UserSelector prefix={`rule-${index}`} value={rule.user_ids ?? []} onChange={user_ids => update(index, { user_ids })} /></div>
        {rule.action === 'block' && <Input label={t('admin.settings.openaiFastPolicy.errorMessage')} value={rule.error_message ?? ''} placeholder={t('admin.settings.openaiFastPolicy.errorMessagePlaceholder')} onChange={error_message => update(index, { error_message })} />}
        <fieldset><legend className="input-label">{t('admin.settings.openaiFastPolicy.modelWhitelist')}</legend><p className="mb-2 text-xs surface-muted">{t('admin.settings.openaiFastPolicy.modelWhitelistHint')}</p>{(rule.model_whitelist ?? []).map((pattern, patternIndex) => <div key={patternIndex} className="mb-2 flex gap-2"><Input aria-label={t('admin.settings.openaiFastPolicy.modelPatternPlaceholder')} value={pattern} placeholder={t('admin.settings.openaiFastPolicy.modelPatternPlaceholder')} onChange={model_whitelist => update(index, { model_whitelist: (rule.model_whitelist ?? []).map((item, i) => i === patternIndex ? model_whitelist : item) })} /><Button variant="ghost" aria-label={t('admin.settings.openaiFastPolicy.removeModelPattern')} onClick={() => update(index, { model_whitelist: (rule.model_whitelist ?? []).filter((_, i) => i !== patternIndex) })}>×</Button></div>)}<Button variant="secondary" size="sm" onClick={() => update(index, { model_whitelist: [...(rule.model_whitelist ?? []), ''] })}>{t('admin.settings.openaiFastPolicy.addModelPattern')}</Button></fieldset>
        {hasModels && <div className="space-y-2"><Select label={t('admin.settings.openaiFastPolicy.fallbackAction')} value={rule.fallback_action ?? 'pass'} options={options(actions)} onChange={fallback_action => update(index, { fallback_action: String(fallback_action) as OpenAIFastPolicyRule['fallback_action'] })} /><p className="text-xs surface-muted">{t('admin.settings.openaiFastPolicy.fallbackActionHint')}</p>{rule.fallback_action === 'block' && <Input aria-label={t('admin.settings.openaiFastPolicy.fallbackErrorMessagePlaceholder')} value={rule.fallback_error_message ?? ''} placeholder={t('admin.settings.openaiFastPolicy.fallbackErrorMessagePlaceholder')} onChange={fallback_error_message => update(index, { fallback_error_message })} />}</div>}
      </article>
    })}
    <Button variant="secondary" onClick={() => onChange({ ...value, rules: [...rules, { service_tier: 'all', action: 'pass', scope: 'all', user_ids: [], model_whitelist: [] }] })}>{t('admin.settings.openaiFastPolicy.addRule')}</Button>
  </div></section>
}
