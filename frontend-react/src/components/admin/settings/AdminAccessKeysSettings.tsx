// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/settings/AdminAccessKeysSettings.vue
import { useSetup, ref, computed, watch, onMounted, useI18n, cls, vFor, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import * as api from '@/api/admin/adminAccessKeys'
import type { AccessRule, AdminKey, AdminKeyInput, Permission } from '@/api/admin/adminAccessKeys'
import { getAllIncludingInactive } from '@/api/admin/groups'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { useAdminAccessKeyPermissions } from '@/lib/vueAdminAccessKeyPermissions'
import { isStepUpCancelled, useStepUp } from '@/lib/vueStepUp'
import { CheckboxDropdown } from '@/components/common/Select'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

export default function AdminAccessKeysSettings(props: any) {
  const $s = useSetup((props: any) => {


    const { t, locale } = useI18n()
    const { permissionLabel, permissionCategory } = useAdminAccessKeyPermissions()
    const stepUp = useStepUp()
    const items = ref<AdminKey[]>([])
    const permissions = ref<Permission[]>([])
    const groups = ref<{ id: number; name: string }[]>([])
    const loading = ref(false)
    const loaded = ref(false)
    const busy = ref(false)
    const error = ref('')
    const notice = ref('')
    const secret = ref('')
    const draft = ref<AdminKeyInput | null>(null)
    const editingID = ref('')
    const expiration = ref('')
    const initialExpiration = ref('')
    const ips = ref('')
    const fullAccessPrompt = ref(false)
    const fullAccessPhrase = ref('')
    const fullAccessConfirmed = ref(false)
    // 切换语言后重新阅读当前语言的风险说明，不能复用尚未保存的扩权确认。
    watch(locale, () => {
      if (fullAccessConfirmed.value && draft.value) draft.value.policy.full_access = false
      fullAccessConfirmed.value = false
      cancelFullAccess()
    })
    const accountTypes = ['oauth', 'setup-token', 'apikey', 'upstream', 'bedrock', 'service_account']
    const accountPermissions = computed(() => permissions.value.filter(p => p.scope === 'account'))
    const groupPermissions = computed(() => permissions.value.filter(p => p.scope === 'group'))
    const globalCategories = computed(() => {
      const categories = new Map<string, Permission[]>()
      for (const permission of permissions.value.filter(p => p.scope === 'global')) {
        const name = permissionCategory(permission)
        categories.set(name, [...(categories.get(name) || []), permission])
      }
      return Array.from(categories, ([name, permissions]) => ({ name, permissions }))
    })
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
      const selectedGroups = rule.all_groups ? t('adminAccessKeys.allGroupsSummary') : rule.group_ids.map(id => groups.value.find(group => group.id === id)?.name || t('adminAccessKeys.groupFallback', { id })).join(t('adminAccessKeys.listSeparator')) || t('adminAccessKeys.noGroups')
      const groupLabel = selectedGroups + (rule.include_ungrouped ? t('adminAccessKeys.ungroupedSummary') : '')
      const types = rule.account_types.join(t('adminAccessKeys.listSeparator')) || t('adminAccessKeys.noAccountTypes')
      const platforms = rule.platforms.join(t('adminAccessKeys.listSeparator')) || t('adminAccessKeys.anyPlatform')
      return t('adminAccessKeys.ruleSummary', { groups: groupLabel, types, platforms, count: rule.permissions.length })
    }
    function emptyRule(): AccessRule { return { permissions: [], group_ids: [], all_groups: false, include_ungrouped: false, account_types: [], platforms: [] } }
    function report(e: unknown) { if (!isStepUpCancelled(e)) error.value = (e as { message?: string })?.message || t('adminAccessKeys.operationFailed') }
    async function load() {
      loading.value = true
      error.value = ''
      try {
        const [result, allGroups] = await Promise.all([api.list(), getAllIncludingInactive()])
        items.value = (result.items ?? []).map(normalizeItem)
        permissions.value = result.permissions ?? []
        groups.value = allGroups ?? []
        loaded.value = true
      } catch (e) { report(e) } finally { loading.value = false }
    }
    function edit(item?: AdminKey) {
      error.value = ''; notice.value = ''; secret.value = ''
      cancelFullAccess()
      fullAccessConfirmed.value = false
      editingID.value = item?.id || ''
      draft.value = item ? JSON.parse(JSON.stringify({ name: item.name, description: item.description, enabled: item.enabled, expires_at: item.expires_at, allowed_ips: item.allowed_ips, policy: item.policy })) : { name: '', description: '', enabled: true, expires_at: null, allowed_ips: [], policy: { rules: [emptyRule()], global_permissions: [] } }
      const date = item?.expires_at ? new Date(item.expires_at) : null
      expiration.value = date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
      initialExpiration.value = expiration.value
      ips.value = item?.allowed_ips.join('\n') || ''
    }
    function changeFullAccess(event: Event) {
      if (!draft.value || busy.value) return
      if ((event.target as HTMLInputElement).checked) {
        fullAccessPhrase.value = ''
        fullAccessPrompt.value = true
      } else {
        draft.value.policy.full_access = false
        fullAccessConfirmed.value = false
      }
    }
    function cancelFullAccess() {
      fullAccessPrompt.value = false
      fullAccessPhrase.value = ''
    }
    function confirmFullAccess() {
      if (!draft.value || fullAccessPhrase.value !== t('adminAccessKeys.fullAccessPhrase')) return
      draft.value.policy.full_access = true
      fullAccessConfirmed.value = true
      cancelFullAccess()
    }
    async function mutate(action: () => Promise<void>) {
      busy.value = true; error.value = ''; notice.value = ''; secret.value = ''
      try { await stepUp.run(action) } catch (e) { report(e) } finally { busy.value = false }
    }
    function replace(item: AdminKey) { items.value = [normalizeItem(item), ...items.value.filter(key => key.id !== item.id)] }
    async function save() {
      if (!draft.value || busy.value || fullAccessPrompt.value) return
      if (!draft.value.name.trim()) { error.value = t('adminAccessKeys.nameRequired'); return }
      const date = expiration.value ? new Date(expiration.value) : null
      if (date && !Number.isFinite(date.getTime())) { error.value = t('adminAccessKeys.expirationInvalid'); return }
      const input: AdminKeyInput = JSON.parse(JSON.stringify(draft.value))
      input.confirm_full_access = !!input.policy.full_access && fullAccessConfirmed.value
      input.name = input.name.trim()
      // 未修改日期时保留服务端原值，避免丢失秒数、微秒或时区精度。
      if (expiration.value !== initialExpiration.value) input.expires_at = date?.toISOString() || null
      input.allowed_ips = ips.value.split(/[\n,]/).map(ip => ip.trim()).filter(Boolean)
      await mutate(async () => {
        if (editingID.value) replace(await api.update(editingID.value, input))
        else { const result = await api.create(input); replace(result.item); secret.value = result.key }
        draft.value = null
        notice.value = t('adminAccessKeys.saved')
      })
    }
    async function toggle(item: AdminKey) { await mutate(async () => { replace(await api.update(item.id, { name: item.name, description: item.description, enabled: !item.enabled, expires_at: item.expires_at, allowed_ips: item.allowed_ips, policy: item.policy })); notice.value = t('adminAccessKeys.statusUpdated') }) }
    async function rotateKey(item: AdminKey) {
      if (!confirm(t('adminAccessKeys.rotateConfirm', { name: item.name }))) return
      await mutate(async () => { const result = await api.rotate(item.id); replace(result.item); secret.value = result.key; notice.value = t('adminAccessKeys.rotated') })
    }
    async function revokeKey(item: AdminKey) {
      if (!confirm(t('adminAccessKeys.revokeConfirm', { name: item.name }))) return
      await mutate(async () => { await api.revoke(item.id); replace({ ...item, enabled: false, revoked_at: new Date().toISOString() }); if (editingID.value === item.id) draft.value = null; notice.value = t('adminAccessKeys.revoked') })
    }
    async function deleteRecord(item: AdminKey) {
      if (busy.value || !item.revoked_at) return
      if (!confirm(t('adminAccessKeys.deleteConfirm', { name: item.name }))) return
      await mutate(async () => {
        await api.deleteRecord(item.id)
        items.value = items.value.filter(key => key.id !== item.id)
        if (editingID.value === item.id) draft.value = null
        notice.value = t('adminAccessKeys.removed')
      })
    }
    async function copySecret() { try { await navigator.clipboard.writeText(secret.value); notice.value = t('adminAccessKeys.copied') } catch { error.value = t('adminAccessKeys.copyFailed') } }
    function status(item: AdminKey) { return item.revoked_at ? t('adminAccessKeys.statusRevoked') : !item.enabled ? t('adminAccessKeys.statusDisabled') : item.expires_at && new Date(item.expires_at).getTime() <= Date.now() ? t('adminAccessKeys.statusExpired') : t('adminAccessKeys.statusEnabled') }
    onMounted(load)

    return { t, copySecret, edit, load, status, ruleSummary, toggle, rotateKey, revokeKey, deleteRecord, changeFullAccess, accountTypes, permissionLabel, emptyRule, save, cancelFullAccess, confirmFullAccess, stepUp, error, notice, secret, busy, loading, loaded, items, editingID, draft, expiration, ips, fullAccessPrompt, groups, accountPermissions, groupPermissions, globalCategories, fullAccessPhrase }
  }, props)
  const { t, copySecret, edit, load, status, ruleSummary, toggle, rotateKey, revokeKey, deleteRecord, changeFullAccess, accountTypes, permissionLabel, emptyRule, save, cancelFullAccess, confirmFullAccess, stepUp, error, notice, secret, busy, loading, loaded, items, editingID, draft, expiration, ips, fullAccessPrompt, groups, accountPermissions, groupPermissions, globalCategories, fullAccessPhrase } = $s
  return (
    <>
      <section className={cls("card space-y-4 p-6", props.className)} aria-label={t('adminAccessKeys.title')}>
              <h2 className="text-lg font-semibold">{t('adminAccessKeys.title')}</h2>
              <p className="text-sm text-gray-500">{t('adminAccessKeys.authorizationHint')}</p>
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('adminAccessKeys.sharedAccountWarning')}</p>
              {error.value ? <p className="text-sm text-red-600" role="alert">{error.value}</p> : null}
              {notice.value ? <p className="text-sm text-green-600" role="status">{notice.value}</p> : null}
              {secret.value ? <div className="space-y-2 rounded-lg border border-amber-300 p-4">
                  <p>{t('adminAccessKeys.secretWarning')}</p>
                  <code className="block select-all break-all">{secret.value}</code>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={copySecret}>{t('adminAccessKeys.copySecret')}</button>
                  <button className="btn btn-secondary btn-sm"
                    type="button"
                    data-test="dismiss-secret"
                    onClick={($event: any) => secret.value = ''}>{t('adminAccessKeys.dismissSecret')}</button>
                </div> : null}
              <div className="flex gap-2">
                <button className="btn btn-primary"
                  type="button"
                  data-test="create"
                  disabled={busy.value || loading.value || !loaded.value}
                  onClick={($event: any) => edit()}>{t('adminAccessKeys.create')}</button>
                <button className="btn btn-secondary" type="button" disabled={busy.value || loading.value} onClick={load}>{t('adminAccessKeys.refresh')}</button>
              </div>
              {loading.value ? <p>{t('adminAccessKeys.loading')}</p> : null}
              {vFor(items.value, (item) => (<div className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-4" key={item.id}>
                  <p className="font-medium">{item.name}{" "}<code>{item.key_prefix}…</code>{" · "}{status(item)}</p>
                  <p className="text-sm text-gray-500">
                    {item.description || t('adminAccessKeys.noDescription')}
                    {" · "}
                    {t('adminAccessKeys.expires', { value: item.expires_at || t('adminAccessKeys.never') })}
                  </p>
                  <p className="text-sm text-gray-500">
                    {t('adminAccessKeys.lastUsed', { value: item.last_used_at || t('adminAccessKeys.neverUsed') })}
                    {" "}
                    {item.last_used_ip}
                  </p>
                  <div className="space-y-1 text-sm text-gray-500" aria-label={t('adminAccessKeys.summaryLabel')}>
                    {item.policy.full_access ? <p className="font-semibold text-red-600">{t('adminAccessKeys.fullAccessLabel')}</p> : null}
                    <p>
                      {t('adminAccessKeys.summary', { globals: item.policy.global_permissions.length, rules: item.policy.rules.length })}
                    </p>
                    {vFor(item.policy.rules, (rule, index) => (<p key={index}>{t('adminAccessKeys.ruleLine', { index: index + 1, summary: ruleSummary(rule) })}</p>))}
                  </div>
                  {!item.revoked_at ? <div className="flex flex-wrap gap-2">
                      <button className="btn btn-secondary btn-sm" type="button" disabled={busy.value} onClick={($event: any) => edit(item)}>{t('adminAccessKeys.editPermissions')}</button>
                      <button className="btn btn-secondary btn-sm" type="button" disabled={busy.value} onClick={($event: any) => toggle(item)}>{item.enabled ? t('adminAccessKeys.disable') : t('adminAccessKeys.enable')}</button>
                      <button className="btn btn-secondary btn-sm" type="button" disabled={busy.value} onClick={($event: any) => rotateKey(item)}>{t('adminAccessKeys.rotate')}</button>
                      <button className="btn btn-secondary btn-sm text-red-600"
                        type="button"
                        disabled={busy.value}
                        onClick={($event: any) => revokeKey(item)}>{t('adminAccessKeys.revoke')}</button>
                    </div> : <div>
                      <button className="btn btn-secondary btn-sm text-red-600"
                        type="button"
                        disabled={busy.value}
                        onClick={($event: any) => deleteRecord(item)}>{t('adminAccessKeys.deleteRecord')}</button>
                    </div>}
                </div>))}
              {draft.value ? <div className="space-y-4 rounded-lg border border-[var(--surface-edge)] p-4">
                  <h3 className="font-semibold">{editingID.value ? t('adminAccessKeys.editTitle') : t('adminAccessKeys.createTitle')}</h3>
                  <label className="block">
                    {t('adminAccessKeys.name')}
                    <input className="input mt-1"
                      data-test="name"
                      maxLength="100"
                      value={draft.value.name ?? ''}
                      onChange={($event: any) => { draft.value.name = $event.target.value }} />
                  </label>
                  <label className="block">
                    {t('adminAccessKeys.description')}
                    <textarea className="input mt-1"
                      maxLength="1000"
                      value={draft.value.description ?? ''}
                      onChange={($event: any) => { draft.value.description = $event.target.value }}></textarea>
                  </label>
                  <label className="block">
                    {t('adminAccessKeys.expiration')}
                    <input className="input mt-1"
                      type="datetime-local"
                      value={expiration.value ?? ''}
                      onChange={($event: any) => { expiration.value = $event.target.value }} />
                  </label>
                  <label className="block">
                    {t('adminAccessKeys.allowedIps')}
                    <textarea className="input mt-1"
                      placeholder={"192.0.2.1\n2001:db8::/32"}
                      value={ips.value ?? ''}
                      onChange={($event: any) => { ips.value = $event.target.value }}></textarea>
                  </label>
                  <label className="flex gap-2">
                    <input type="checkbox"
                      checked={chkChecked(draft.value.enabled, undefined, undefined)}
                      onChange={($event: any) => { draft.value.enabled = chkNext(draft.value.enabled, undefined, $event.target.checked, undefined, undefined) as any }} />
                    {t('adminAccessKeys.enabled')}
                  </label>
                  <div className="space-y-2 rounded-lg border border-red-300 p-3">
                    <label className="flex gap-2">
                      <input data-test="full-access"
                        type="checkbox"
                        checked={draft.value.policy.full_access || fullAccessPrompt.value}
                        disabled={busy.value}
                        onChange={changeFullAccess} />
                      {t('adminAccessKeys.fullAccessLabel')}
                    </label>
                    <p className="text-sm text-red-700 dark:text-red-300">{t('adminAccessKeys.fullAccessWarning')}</p>
                    {draft.value.policy.full_access ? <p className="text-sm">{t('adminAccessKeys.rulesSuspended')}</p> : null}
                  </div>
                  <fieldset className="space-y-4" disabled={busy.value || !!draft.value.policy.full_access}>
                    {vFor(draft.value.policy.rules, (rule, index) => (<fieldset className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-3" key={index}>
                        <legend>{t('adminAccessKeys.ruleLegend', { index: index + 1 })}</legend>
                        <label className="flex gap-2">
                          <input type="checkbox"
                            checked={chkChecked(rule.all_groups, undefined, undefined)}
                            onChange={($event: any) => { rule.all_groups = chkNext(rule.all_groups, undefined, $event.target.checked, undefined, undefined) as any }} />
                          {t('adminAccessKeys.allGroups')}
                        </label>
                        <div className="space-y-1">
                          {t('adminAccessKeys.groups')}
                          <CheckboxDropdown data-test={`groups-${index}`}
                            options={groups.value.map(group => ({ value: group.id, label: group.name }))}
                            label={t('adminAccessKeys.groups')}
                            disabled={rule.all_groups}
                            value={rule.group_ids}
                            onChange={(v: any) => { rule.group_ids = v }} />
                        </div>
                        <label className="flex gap-2">
                          <input type="checkbox"
                            checked={chkChecked(rule.include_ungrouped, undefined, undefined)}
                            onChange={($event: any) => { rule.include_ungrouped = chkNext(rule.include_ungrouped, undefined, $event.target.checked, undefined, undefined) as any }} />
                          {t('adminAccessKeys.includeUngrouped')}
                        </label>
                        <div>
                          {t('adminAccessKeys.accountTypes')}
                          <div className="flex flex-wrap gap-4">
                            {vFor(accountTypes, (type) => (<label className="flex gap-2" key={type}>
                                <input type="checkbox"
                                  value={type}
                                  checked={chkChecked(rule.account_types, type, undefined)}
                                  onChange={($event: any) => { rule.account_types = chkNext(rule.account_types, type, $event.target.checked, undefined, undefined) as any }} />
                                {type}
                              </label>))}
                          </div>
                        </div>
                        <div className="space-y-1">
                          {t('adminAccessKeys.platforms')}
                          <CheckboxDropdown options={CONCRETE_PLATFORM_OPTIONS}
                            label={t('adminAccessKeys.platforms')}
                            value={rule.platforms}
                            onChange={(v: any) => { rule.platforms = v }} />
                        </div>
                        <div>
                          {t('adminAccessKeys.accountOperations')}
                          <div className="grid gap-2 sm:grid-cols-2">
                            {vFor(accountPermissions.value, (permission) => (<label className="flex gap-2" key={permission.id}>
                                <input type="checkbox"
                                  value={permission.id}
                                  checked={chkChecked(rule.permissions, permission.id, undefined)}
                                  onChange={($event: any) => { rule.permissions = chkNext(rule.permissions, permission.id, $event.target.checked, undefined, undefined) as any }} />
                                {permissionLabel(permission)}
                                {" "}
                                <span className="text-xs text-gray-500">{permission.id}</span>
                              </label>))}
                          </div>
                        </div>
                        {groupPermissions.value.length ? <div className="space-y-2 rounded border border-amber-300 p-3">
                            <p>{t('adminAccessKeys.groupOperations')}</p>
                            <p className="text-sm text-amber-700 dark:text-amber-300">{t('adminAccessKeys.modelAllowlistHint')}</p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {vFor(groupPermissions.value, (permission) => (<label className="flex gap-2" key={permission.id}>
                                  <input type="checkbox"
                                    value={permission.id}
                                    checked={chkChecked(rule.permissions, permission.id, undefined)}
                                    onChange={($event: any) => { rule.permissions = chkNext(rule.permissions, permission.id, $event.target.checked, undefined, undefined) as any }} />
                                  {permissionLabel(permission)}
                                  {" "}
                                  <span className="text-xs text-gray-500">{permission.id}</span>
                                </label>))}
                            </div>
                          </div> : null}
                        <button className="btn btn-secondary btn-sm" type="button" onClick={($event: any) => draft.value.policy.rules.splice(index, 1)}>{t('adminAccessKeys.removeRule')}</button>
                      </fieldset>))}
                    <button className="btn btn-secondary btn-sm"
                      type="button"
                      data-test="add-rule"
                      onClick={($event: any) => draft.value.policy.rules.push(emptyRule())}>{t('adminAccessKeys.addRule')}</button>
                    <fieldset className="space-y-3 rounded-lg border border-amber-300 p-3">
                      <legend>{t('adminAccessKeys.globalPermissions')}</legend>
                      {vFor(globalCategories.value, (category) => (<fieldset className="space-y-2 rounded border border-[var(--surface-edge)] p-3" key={category.name}>
                          <legend className="text-sm font-medium">{category.name}</legend>
                          {vFor(category.permissions, (permission) => (<label className="flex gap-2" key={permission.id}>
                              <input type="checkbox"
                                value={permission.id}
                                checked={chkChecked(draft.value.policy.global_permissions, permission.id, undefined)}
                                onChange={($event: any) => { draft.value.policy.global_permissions = chkNext(draft.value.policy.global_permissions, permission.id, $event.target.checked, undefined, undefined) as any }} />
                              {permissionLabel(permission)}
                              {" "}
                              <span className="text-xs text-gray-500">{permission.id}</span>
                            </label>))}
                        </fieldset>))}
                    </fieldset>
                  </fieldset>
                  <div className="flex gap-2">
                    <button className="btn btn-primary"
                      type="button"
                      data-test="save"
                      disabled={busy.value || fullAccessPrompt.value}
                      onClick={save}>{busy.value ? t('adminAccessKeys.processing') : t('adminAccessKeys.save')}</button>
                    <button className="btn btn-secondary" type="button" disabled={busy.value} onClick={($event: any) => draft.value = null}>{t('adminAccessKeys.cancel')}</button>
                  </div>
                </div> : null}
              <BaseDialog open={fullAccessPrompt.value}
                title={t('adminAccessKeys.fullAccessConfirmTitle')}
                width="normal"
                onClose={cancelFullAccess}
                footer={<Fragment><button className="btn btn-secondary" type="button" data-test="full-access-cancel" onClick={cancelFullAccess}>{t('adminAccessKeys.cancel')}</button><button className="btn btn-danger"
                    type="button"
                    data-test="full-access-confirm"
                    disabled={fullAccessPhrase.value !== t('adminAccessKeys.fullAccessPhrase')}
                    onClick={confirmFullAccess}>{t('adminAccessKeys.fullAccessConfirmTitle')}</button></Fragment>}>
                <p className="text-red-700 dark:text-red-300">{t('adminAccessKeys.fullAccessWarning')}</p>
                <label className="mt-4 block">
                  {t('adminAccessKeys.fullAccessPhraseHint', { phrase: t('adminAccessKeys.fullAccessPhrase') })}
                  <input className="input mt-1"
                    data-test="full-access-phrase"
                    autoComplete="off"
                    value={fullAccessPhrase.value ?? ''}
                    onChange={($event: any) => { fullAccessPhrase.value = $event.target.value }} />
                </label>
              </BaseDialog>
              <TotpStepUpDialog controller={stepUp} />
            </section>
    </>
  )
}
