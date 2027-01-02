import { Fragment, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import * as api from '@/api/admin/adminAccessKeys'
import type { AccessRule, AdminKey, AdminKeyInput, Permission } from '@/api/admin/adminAccessKeys'
import { getAllIncludingInactive } from '@/api/admin/groups'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { useAdminAccessKeyPermissions } from '@/lib/adminAccessKeyPermissions'
import { isStepUpCancelled, useStepUp } from '@/lib/stepUp'
import { CheckboxDropdown } from '@/components/common/Select'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

const ACCOUNT_TYPES = ['oauth', 'setup-token', 'apikey', 'upstream', 'bedrock', 'service_account']

function toggleArrayValue(list: string[], value: string, checked: boolean): string[] {
  if (checked) return list.includes(value) ? list : [...list, value]
  return list.filter(item => item !== value)
}

export default function AdminAccessKeysSettings(props: any) {
  const { t, i18n } = useTranslation()
  const { permissionLabel, permissionCategory } = useAdminAccessKeyPermissions()
  const stepUp = useStepUp()
  const [items, setItems] = useState<AdminKey[]>([])
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [secret, setSecret] = useState('')
  const [draft, setDraft] = useState<AdminKeyInput | null>(null)
  const [editingID, setEditingID] = useState('')
  const [expiration, setExpiration] = useState('')
  const [initialExpiration, setInitialExpiration] = useState('')
  const [ips, setIps] = useState('')
  const [fullAccessPrompt, setFullAccessPrompt] = useState(false)
  const [fullAccessPhrase, setFullAccessPhrase] = useState('')
  const [fullAccessConfirmed, setFullAccessConfirmed] = useState(false)
  const accountTypes = ACCOUNT_TYPES

  const locale = i18n.resolvedLanguage || i18n.language || 'zh'
  const prevLocale = useRef(locale)
  useEffect(() => {
    if (prevLocale.current === locale) return
    prevLocale.current = locale
    // 切换语言后重新阅读当前语言的风险说明，不能复用尚未保存的扩权确认。
    if (fullAccessConfirmed && draft) setDraft(d => d ? { ...d, policy: { ...d.policy, full_access: false } } : d)
    setFullAccessConfirmed(false)
    setFullAccessPrompt(false)
    setFullAccessPhrase('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale])

  const accountPermissions = permissions.filter(p => p.scope === 'account')
  const groupPermissions = permissions.filter(p => p.scope === 'group')
  const globalCategories = (() => {
    const categories = new Map<string, Permission[]>()
    for (const permission of permissions.filter(p => p.scope === 'global')) {
      const name = permissionCategory(permission)
      categories.set(name, [...(categories.get(name) || []), permission])
    }
    return Array.from(categories, ([name, perms]) => ({ name, permissions: perms }))
  })()

  // Go 的空切片可能序列化为 null；统一为空数组且不增加任何授权。
  function normalizeItem(item: AdminKey): AdminKey {
    return { ...item, allowed_ips: item.allowed_ips ?? [], policy: {
      full_access: item.policy?.full_access ?? false,
      global_permissions: item.policy?.global_permissions ?? [],
      rules: (item.policy?.rules ?? []).map(rule => ({ ...rule,
        permissions: rule.permissions ?? [], group_ids: rule.group_ids ?? [],
        account_types: rule.account_types ?? [], platforms: rule.platforms ?? []
      }))
    } }
  }
  function ruleSummary(rule: AccessRule): string {
    const selectedGroups = rule.all_groups ? t('adminAccessKeys.allGroupsSummary') : rule.group_ids.map(id => groups.find(group => group.id === id)?.name || t('adminAccessKeys.groupFallback', { id })).join(t('adminAccessKeys.listSeparator')) || t('adminAccessKeys.noGroups')
    const groupLabel = selectedGroups + (rule.include_ungrouped ? t('adminAccessKeys.ungroupedSummary') : '')
    const types = rule.account_types.join(t('adminAccessKeys.listSeparator')) || t('adminAccessKeys.noAccountTypes')
    const platforms = rule.platforms.join(t('adminAccessKeys.listSeparator')) || t('adminAccessKeys.anyPlatform')
    return t('adminAccessKeys.ruleSummary', { groups: groupLabel, types, platforms, count: rule.permissions.length })
  }
  function emptyRule(): AccessRule { return { permissions: [], group_ids: [], all_groups: false, include_ungrouped: false, account_types: [], platforms: [] } }
  function report(e: unknown) { if (!isStepUpCancelled(e)) setError((e as { message?: string })?.message || t('adminAccessKeys.operationFailed')) }
  async function load() {
    setLoading(true)
    setError('')
    try {
      const [result, allGroups] = await Promise.all([api.list(), getAllIncludingInactive()])
      setItems((result.items ?? []).map(normalizeItem))
      setPermissions(result.permissions ?? [])
      setGroups(allGroups ?? [])
      setLoaded(true)
    } catch (e) { report(e) } finally { setLoading(false) }
  }
  function cancelFullAccess() {
    setFullAccessPrompt(false)
    setFullAccessPhrase('')
  }
  function edit(item?: AdminKey) {
    setError(''); setNotice(''); setSecret('')
    cancelFullAccess()
    setFullAccessConfirmed(false)
    setEditingID(item?.id || '')
    setDraft(item ? JSON.parse(JSON.stringify({ name: item.name, description: item.description, enabled: item.enabled, expires_at: item.expires_at, allowed_ips: item.allowed_ips, policy: item.policy })) : { name: '', description: '', enabled: true, expires_at: null, allowed_ips: [], policy: { rules: [emptyRule()], global_permissions: [] } })
    const date = item?.expires_at ? new Date(item.expires_at) : null
    const nextExpiration = date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
    setExpiration(nextExpiration)
    setInitialExpiration(nextExpiration)
    setIps(item?.allowed_ips.join('\n') || '')
  }
  function changeFullAccess(event: ChangeEvent<HTMLInputElement>) {
    if (!draft || busy) return
    if ((event.target as HTMLInputElement).checked) {
      setFullAccessPhrase('')
      setFullAccessPrompt(true)
    } else {
      setDraft(d => d ? { ...d, policy: { ...d.policy, full_access: false } } : d)
      setFullAccessConfirmed(false)
    }
  }
  function confirmFullAccess() {
    if (!draft || fullAccessPhrase !== t('adminAccessKeys.fullAccessPhrase')) return
    setDraft(d => d ? { ...d, policy: { ...d.policy, full_access: true } } : d)
    setFullAccessConfirmed(true)
    cancelFullAccess()
  }
  async function mutate(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice(''); setSecret('')
    try { await stepUp.run(action) } catch (e) { report(e) } finally { setBusy(false) }
  }
  function replace(item: AdminKey) { setItems(current => [normalizeItem(item), ...current.filter(key => key.id !== item.id)]) }
  async function save() {
    if (!draft || busy || fullAccessPrompt) return
    if (!draft.name.trim()) { setError(t('adminAccessKeys.nameRequired')); return }
    const date = expiration ? new Date(expiration) : null
    if (date && !Number.isFinite(date.getTime())) { setError(t('adminAccessKeys.expirationInvalid')); return }
    const input: AdminKeyInput = JSON.parse(JSON.stringify(draft))
    input.confirm_full_access = !!input.policy.full_access && fullAccessConfirmed
    input.name = input.name.trim()
    // 未修改日期时保留服务端原值，避免丢失秒数、微秒或时区精度。
    if (expiration !== initialExpiration) input.expires_at = date?.toISOString() || null
    input.allowed_ips = ips.split(/[\n,]/).map(ip => ip.trim()).filter(Boolean)
    await mutate(async () => {
      if (editingID) replace(await api.update(editingID, input))
      else { const result = await api.create(input); replace(result.item); setSecret(result.key) }
      setDraft(null)
      setNotice(t('adminAccessKeys.saved'))
    })
  }
  async function toggle(item: AdminKey) { await mutate(async () => { replace(await api.update(item.id, { name: item.name, description: item.description, enabled: !item.enabled, expires_at: item.expires_at, allowed_ips: item.allowed_ips, policy: item.policy })); setNotice(t('adminAccessKeys.statusUpdated')) }) }
  async function rotateKey(item: AdminKey) {
    if (!confirm(t('adminAccessKeys.rotateConfirm', { name: item.name }))) return
    await mutate(async () => { const result = await api.rotate(item.id); replace(result.item); setSecret(result.key); setNotice(t('adminAccessKeys.rotated')) })
  }
  async function revokeKey(item: AdminKey) {
    if (!confirm(t('adminAccessKeys.revokeConfirm', { name: item.name }))) return
    await mutate(async () => { await api.revoke(item.id); replace({ ...item, enabled: false, revoked_at: new Date().toISOString() }); if (editingID === item.id) setDraft(null); setNotice(t('adminAccessKeys.revoked')) })
  }
  async function deleteRecord(item: AdminKey) {
    if (busy || !item.revoked_at) return
    if (!confirm(t('adminAccessKeys.deleteConfirm', { name: item.name }))) return
    await mutate(async () => {
      await api.deleteRecord(item.id)
      setItems(current => current.filter(key => key.id !== item.id))
      if (editingID === item.id) setDraft(null)
      setNotice(t('adminAccessKeys.removed'))
    })
  }
  async function copySecret() { try { await navigator.clipboard.writeText(secret); setNotice(t('adminAccessKeys.copied')) } catch { setError(t('adminAccessKeys.copyFailed')) } }
  function status(item: AdminKey) { return item.revoked_at ? t('adminAccessKeys.statusRevoked') : !item.enabled ? t('adminAccessKeys.statusDisabled') : item.expires_at && new Date(item.expires_at).getTime() <= Date.now() ? t('adminAccessKeys.statusExpired') : t('adminAccessKeys.statusEnabled') }
  function statusClass(item: AdminKey) { return item.revoked_at ? 'badge-danger' : !item.enabled ? 'badge-gray' : item.expires_at && new Date(item.expires_at).getTime() <= Date.now() ? 'badge-warning' : 'badge-success' }

  function patchRule(index: number, patch: Partial<AccessRule>) {
    setDraft(d => d ? { ...d, policy: { ...d.policy, rules: d.policy.rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule) } } : d)
  }
  function removeRule(index: number) {
    setDraft(d => d ? { ...d, policy: { ...d.policy, rules: d.policy.rules.filter((_, i) => i !== index) } } : d)
  }
  function addRule() {
    setDraft(d => d ? { ...d, policy: { ...d.policy, rules: [...d.policy.rules, emptyRule()] } } : d)
  }
  function toggleGlobalPermission(permissionId: string, checked: boolean) {
    setDraft(d => d ? { ...d, policy: { ...d.policy, global_permissions: toggleArrayValue(d.policy.global_permissions, permissionId, checked) } } : d)
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [])

  return (
    <section className={cls("card workspace-shell", props.className)} aria-label={t('adminAccessKeys.title')}>
      <div className="section-head"><div className="card-header-stack">
      <h2 className="text-lg font-semibold">{t('adminAccessKeys.title')}</h2>
      <p className="text-sm surface-muted">{t('adminAccessKeys.authorizationHint')}</p>
      </div></div>
      <div className="section-body space-y-4">
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('adminAccessKeys.sharedAccountWarning')}</p>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      {notice ? <p className="text-sm text-green-600" role="status">{notice}</p> : null}
      {secret ? <div className="surface-subcard space-y-2 border-amber-300 p-4">
        <p>{t('adminAccessKeys.secretWarning')}</p>
        <code className="block select-all break-all">{secret}</code>
        <button className="btn btn-secondary btn-sm" type="button" onClick={copySecret}>{t('adminAccessKeys.copySecret')}</button>
        <button className="btn btn-secondary btn-sm"
          type="button"
          data-test="dismiss-secret"
          onClick={() => setSecret('')}>{t('adminAccessKeys.dismissSecret')}</button>
      </div> : null}
      <div className="flex gap-2">
        <button className="btn btn-primary"
          type="button"
          data-test="create"
          disabled={busy || loading || !loaded}
          onClick={() => edit()}>{t('adminAccessKeys.create')}</button>
        <button className="btn btn-secondary" type="button" disabled={busy || loading} onClick={load}>{t('adminAccessKeys.refresh')}</button>
      </div>
      {loading ? <p>{t('adminAccessKeys.loading')}</p> : null}
      {items.map(item => (
        <div className="surface-subcard space-y-2 p-4" key={item.id}>
          <p className="flex flex-wrap items-center gap-2 font-medium">{item.name}<code className="rounded surface-inset px-1.5 py-0.5 text-xs">{item.key_prefix}…</code><span className={`badge ${statusClass(item)}`}>{status(item)}</span></p>
          <p className="text-sm surface-muted">
            {item.description || t('adminAccessKeys.noDescription')}
            {" · "}
            {t('adminAccessKeys.expires', { value: item.expires_at || t('adminAccessKeys.never') })}
          </p>
          <p className="text-sm surface-muted">
            {t('adminAccessKeys.lastUsed', { value: item.last_used_at || t('adminAccessKeys.neverUsed') })}
            {" "}
            {item.last_used_ip}
          </p>
          <div className="space-y-1 text-sm surface-muted" aria-label={t('adminAccessKeys.summaryLabel')}>
            {item.policy.full_access ? <p className="font-semibold text-red-600">{t('adminAccessKeys.fullAccessLabel')}</p> : null}
            <p>
              {t('adminAccessKeys.summary', { globals: item.policy.global_permissions.length, rules: item.policy.rules.length })}
            </p>
            {item.policy.rules.map((rule, index) => <p key={index}>{t('adminAccessKeys.ruleLine', { index: index + 1, summary: ruleSummary(rule) })}</p>)}
          </div>
          {!item.revoked_at ? <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={() => edit(item)}>{t('adminAccessKeys.editPermissions')}</button>
            <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={() => toggle(item)}>{item.enabled ? t('adminAccessKeys.disable') : t('adminAccessKeys.enable')}</button>
            <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={() => rotateKey(item)}>{t('adminAccessKeys.rotate')}</button>
            <button className="btn btn-secondary btn-sm text-red-600"
              type="button"
              disabled={busy}
              onClick={() => revokeKey(item)}>{t('adminAccessKeys.revoke')}</button>
          </div> : <div>
            <button className="btn btn-secondary btn-sm text-red-600"
              type="button"
              disabled={busy}
              onClick={() => deleteRecord(item)}>{t('adminAccessKeys.deleteRecord')}</button>
          </div>}
        </div>
      ))}
      {draft ? <div className="surface-subcard space-y-4 p-4">
        <h3 className="font-semibold">{editingID ? t('adminAccessKeys.editTitle') : t('adminAccessKeys.createTitle')}</h3>
        <label className="block">
          {t('adminAccessKeys.name')}
          <input className="input mt-1"
            data-test="name"
            maxLength={100}
            value={draft.name ?? ''}
            onChange={($event: any) => { const value = $event.target.value; setDraft(d => d ? { ...d, name: value } : d) }} />
        </label>
        <label className="block">
          {t('adminAccessKeys.description')}
          <textarea className="input mt-1"
            maxLength={1000}
            value={draft.description ?? ''}
            onChange={($event: any) => { const value = $event.target.value; setDraft(d => d ? { ...d, description: value } : d) }}></textarea>
        </label>
        <label className="block">
          {t('adminAccessKeys.expiration')}
          <input className="input mt-1"
            type="datetime-local"
            value={expiration ?? ''}
            onChange={($event: any) => { setExpiration($event.target.value) }} />
        </label>
        <label className="block">
          {t('adminAccessKeys.allowedIps')}
          <textarea className="input mt-1"
            placeholder={"192.0.2.1\n2001:db8::/32"}
            value={ips ?? ''}
            onChange={($event: any) => { setIps($event.target.value) }}></textarea>
        </label>
        <label className="flex gap-2">
          <input type="checkbox"
            checked={Boolean(draft.enabled)}
            onChange={($event: any) => { const checked = $event.target.checked; setDraft(d => d ? { ...d, enabled: checked } : d) }} />
          {t('adminAccessKeys.enabled')}
        </label>
        <div className="surface-subcard space-y-2 border-red-300 p-3">
          <label className="flex gap-2">
            <input data-test="full-access"
              type="checkbox"
              checked={draft.policy.full_access || fullAccessPrompt}
              disabled={busy}
              onChange={changeFullAccess} />
            {t('adminAccessKeys.fullAccessLabel')}
          </label>
          <p className="text-sm text-red-700 dark:text-red-300">{t('adminAccessKeys.fullAccessWarning')}</p>
          {draft.policy.full_access ? <p className="text-sm">{t('adminAccessKeys.rulesSuspended')}</p> : null}
        </div>
        <fieldset className="space-y-4" disabled={busy || !!draft.policy.full_access}>
          {draft.policy.rules.map((rule, index) => (
            <fieldset className="surface-subcard space-y-3 p-3" key={index}>
              <legend>{t('adminAccessKeys.ruleLegend', { index: index + 1 })}</legend>
              <label className="flex gap-2">
                <input type="checkbox"
                  checked={Boolean(rule.all_groups)}
                  onChange={($event: any) => { patchRule(index, { all_groups: $event.target.checked }) }} />
                {t('adminAccessKeys.allGroups')}
              </label>
              <div className="space-y-1">
                {t('adminAccessKeys.groups')}
                <CheckboxDropdown data-test={`groups-${index}`}
                  options={groups.map(group => ({ value: group.id, label: group.name }))}
                  label={t('adminAccessKeys.groups')}
                  disabled={rule.all_groups}
                  value={rule.group_ids}
                  onChange={(v: any) => { patchRule(index, { group_ids: v }) }} />
              </div>
              <label className="flex gap-2">
                <input type="checkbox"
                  checked={Boolean(rule.include_ungrouped)}
                  onChange={($event: any) => { patchRule(index, { include_ungrouped: $event.target.checked }) }} />
                {t('adminAccessKeys.includeUngrouped')}
              </label>
              <div>
                {t('adminAccessKeys.accountTypes')}
                <div className="flex flex-wrap gap-4">
                  {accountTypes.map(type => (
                    <label className="flex gap-2" key={type}>
                      <input type="checkbox"
                        value={type}
                        checked={rule.account_types.includes(type)}
                        onChange={($event: any) => { patchRule(index, { account_types: toggleArrayValue(rule.account_types, type, $event.target.checked) }) }} />
                      {type}
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                {t('adminAccessKeys.platforms')}
                <CheckboxDropdown options={CONCRETE_PLATFORM_OPTIONS}
                  label={t('adminAccessKeys.platforms')}
                  value={rule.platforms}
                  onChange={(v: any) => { patchRule(index, { platforms: v }) }} />
              </div>
              <div>
                {t('adminAccessKeys.accountOperations')}
                <div className="grid gap-2 sm:grid-cols-2">
                  {accountPermissions.map(permission => (
                    <label className="flex gap-2" key={permission.id}>
                      <input type="checkbox"
                        value={permission.id}
                        checked={rule.permissions.includes(permission.id)}
                        onChange={($event: any) => { patchRule(index, { permissions: toggleArrayValue(rule.permissions, permission.id, $event.target.checked) }) }} />
                      {permissionLabel(permission)}
                      {" "}
                      <span className="text-xs surface-muted">{permission.id}</span>
                    </label>
                  ))}
                </div>
              </div>
              {groupPermissions.length ? <div className="surface-subcard space-y-2 border-amber-300 p-3">
                <p>{t('adminAccessKeys.groupOperations')}</p>
                <p className="text-sm text-amber-700 dark:text-amber-300">{t('adminAccessKeys.modelAllowlistHint')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {groupPermissions.map(permission => (
                    <label className="flex gap-2" key={permission.id}>
                      <input type="checkbox"
                        value={permission.id}
                        checked={rule.permissions.includes(permission.id)}
                        onChange={($event: any) => { patchRule(index, { permissions: toggleArrayValue(rule.permissions, permission.id, $event.target.checked) }) }} />
                      {permissionLabel(permission)}
                      {" "}
                      <span className="text-xs surface-muted">{permission.id}</span>
                    </label>
                  ))}
                </div>
              </div> : null}
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => removeRule(index)}>{t('adminAccessKeys.removeRule')}</button>
            </fieldset>
          ))}
          <button className="btn btn-secondary btn-sm"
            type="button"
            data-test="add-rule"
            onClick={addRule}>{t('adminAccessKeys.addRule')}</button>
          <fieldset className="surface-subcard space-y-3 border-amber-300 p-3">
            <legend>{t('adminAccessKeys.globalPermissions')}</legend>
            {globalCategories.map(category => (
              <fieldset className="surface-subcard space-y-2 p-3" key={category.name}>
                <legend className="text-sm font-medium">{category.name}</legend>
                {category.permissions.map(permission => (
                  <label className="flex gap-2" key={permission.id}>
                    <input type="checkbox"
                      value={permission.id}
                      checked={draft.policy.global_permissions.includes(permission.id)}
                      onChange={($event: any) => { toggleGlobalPermission(permission.id, $event.target.checked) }} />
                    {permissionLabel(permission)}
                    {" "}
                    <span className="text-xs surface-muted">{permission.id}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </fieldset>
        </fieldset>
        <div className="flex gap-2">
          <button className="btn btn-primary"
            type="button"
            data-test="save"
            disabled={busy || fullAccessPrompt}
            onClick={save}>{busy ? t('adminAccessKeys.processing') : t('adminAccessKeys.save')}</button>
          <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => setDraft(null)}>{t('adminAccessKeys.cancel')}</button>
        </div>
      </div> : null}
      <BaseDialog open={fullAccessPrompt}
        title={t('adminAccessKeys.fullAccessConfirmTitle')}
        width="normal"
        onClose={cancelFullAccess}
        footer={<Fragment><button className="btn btn-secondary" type="button" data-test="full-access-cancel" onClick={cancelFullAccess}>{t('adminAccessKeys.cancel')}</button><button className="btn btn-danger"
          type="button"
          data-test="full-access-confirm"
          disabled={fullAccessPhrase !== t('adminAccessKeys.fullAccessPhrase')}
          onClick={confirmFullAccess}>{t('adminAccessKeys.fullAccessConfirmTitle')}</button></Fragment>}>
        <p className="text-red-700 dark:text-red-300">{t('adminAccessKeys.fullAccessWarning')}</p>
        <label className="mt-4 block">
          {t('adminAccessKeys.fullAccessPhraseHint', { phrase: t('adminAccessKeys.fullAccessPhrase') })}
          <input className="input mt-1"
            data-test="full-access-phrase"
            autoComplete="off"
            value={fullAccessPhrase ?? ''}
            onChange={($event: any) => { setFullAccessPhrase($event.target.value) }} />
        </label>
      </BaseDialog>
      <TotpStepUpDialog controller={stepUp} />
      </div>
    </section>
  )
}
