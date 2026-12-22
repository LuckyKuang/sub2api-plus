/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/settings/CodexErrorMessagesPanel.vue
import { useSetup, ref, computed, onMounted, useI18n, cls, vFor, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import {
  getCodexErrorMessages,
  patchCodexErrorMessages,
  type CodexPublicErrorItem,
  type CodexPublicErrorSnapshot,
} from '@/api/admin/settings'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'

export default function CodexErrorMessagesPanel(props: any) {
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()

    const snapshot = ref<CodexPublicErrorSnapshot | null>(null)
    const baselineOverrides = ref<Record<string, string | null>>({})
    const draftOverrides = ref<Record<string, string | null>>({})
    const customEnabled = ref(false)
    const baselineCustomEnabled = ref(false)
    const modeTouched = ref(false)
    const loading = ref(false)
    const saving = ref(false)
    const conflict = ref(false)
    const errorText = ref('')
    const search = ref('')
    const groupFilter = ref('all')
    const onlyCustom = ref(false)
    const onlyAutoSwitch = ref(false)
    const editorAutoSwitch = ref(false)
    const draftSwitches = ref<Record<string, boolean>>({})
    const editingKey = ref('')
    const editorText = ref('')
    const editorError = ref('')
    const dialogOpen = ref(false)

    const groupOptions = computed(() => [
      { value: 'all', label: t('admin.settings.gatewayForwarding.codexErrorMessages.allGroups') },
      { value: 'request', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupRequest') },
      { value: 'service', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupService') },
      { value: 'transport', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupTransport') },
      { value: 'media', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupMedia') },
    ])

    const items = computed<CodexPublicErrorItem[]>(() => snapshot.value?.items ?? [])

    function reasonLabel(item: CodexPublicErrorItem) {
      const path = `admin.settings.gatewayForwarding.codexErrorMessages.reasons.${item.key}`
      const label = t(path)
      return label === path ? item.key : label
    }

    const filteredItems = computed(() => {
      const needle = search.value.trim().toLowerCase()
      return items.value.filter((item) => {
        if (groupFilter.value !== 'all' && item.group !== groupFilter.value) return false
        if (onlyCustom.value && !draftOverrides.value[item.key]) return false
        if (onlyAutoSwitch.value && !draftSwitches.value[item.key]) return false
        if (!needle) return true
        return (
          item.key.toLowerCase().includes(needle) ||
          (item.public_code || '').toLowerCase().includes(needle) ||
          reasonLabel(item).toLowerCase().includes(needle) ||
          item.default_message.toLowerCase().includes(needle) ||
          effectiveMessage(item).toLowerCase().includes(needle)
        )
      })
    })

    const customCount = computed(() => Object.values(draftOverrides.value).filter(Boolean).length)

    const switchChanges = computed(() => Object.fromEntries(items.value
      .filter(item => item.auto_switch_allowed && item.auto_switch !== draftSwitches.value[item.key])
      .map(item => [item.key, draftSwitches.value[item.key]])))

    const dirty = computed(() => {
      if (Object.keys(switchChanges.value).length) return true
      if (customEnabled.value !== baselineCustomEnabled.value) return true
      const keys = new Set([...Object.keys(baselineOverrides.value), ...Object.keys(draftOverrides.value)])
      for (const key of keys) {
        if ((baselineOverrides.value[key] || null) !== (draftOverrides.value[key] || null)) return true
      }
      return false
    })

    const saveEnablesCustom = computed(() => {
      if (modeTouched.value || baselineCustomEnabled.value) return false
      const keys = new Set([...Object.keys(baselineOverrides.value), ...Object.keys(draftOverrides.value)])
      for (const key of keys) {
        const before = baselineOverrides.value[key] || null
        const after = draftOverrides.value[key] || null
        if (after && after !== before) return true
      }
      return false
    })

    const saveButtonLabel = computed(() => {
      if (saving.value) return t('admin.settings.gatewayForwarding.codexErrorMessages.saving')
      if (saveEnablesCustom.value) return t('admin.settings.gatewayForwarding.codexErrorMessages.saveAndEnable')
      return t('admin.settings.gatewayForwarding.codexErrorMessages.save')
    })

    function effectiveMessage(item: CodexPublicErrorItem) {
      const custom = draftOverrides.value[item.key]
      return customEnabled.value && custom ? custom : item.default_message
    }

    function sourceLabel(item: CodexPublicErrorItem) {
      const draft = draftOverrides.value[item.key]
      if (draft) {
        return customEnabled.value
          ? t('admin.settings.gatewayForwarding.codexErrorMessages.sourceCustom')
          : t('admin.settings.gatewayForwarding.codexErrorMessages.sourceCustomInactive')
      }
      return t('admin.settings.gatewayForwarding.codexErrorMessages.sourceDefault')
    }

    function applySnapshot(next: CodexPublicErrorSnapshot) {
      snapshot.value = next
      cancelEditing()
      draftSwitches.value = Object.fromEntries(next.items.map(item => [item.key, item.auto_switch]))
      baselineCustomEnabled.value = next.custom_enabled
      customEnabled.value = next.custom_enabled
      modeTouched.value = false
      const overrides: Record<string, string | null> = {}
      for (const item of next.items) {
        if (item.custom_message) overrides[item.key] = item.custom_message
      }
      baselineOverrides.value = { ...overrides }
      draftOverrides.value = { ...overrides }
      conflict.value = false
      editorError.value = ''
    }

    async function load() {
      loading.value = true
      errorText.value = ''
      try {
        applySnapshot(await getCodexErrorMessages())
      } catch {
        errorText.value = t('admin.settings.gatewayForwarding.codexErrorMessages.loadFailed')
      } finally {
        loading.value = false
      }
    }

    const editorCodePoints = computed(() => Array.from(editorText.value).length)

    function startEditing(item: CodexPublicErrorItem) {
      editingKey.value = item.key
      editorAutoSwitch.value = draftSwitches.value[item.key] ?? false
      editorText.value = draftOverrides.value[item.key] || ''
      editorError.value = ''
    }

    function cancelEditing() {
      editingKey.value = ''
      editorText.value = ''
      editorError.value = ''
    }

    function applyEditing(item: CodexPublicErrorItem) {
      const value = editorText.value.trim()
      if ([...value].length > 500) {
        editorError.value = t('admin.settings.gatewayForwarding.codexErrorMessages.limitExceeded')
        return
      }
      if (Array.from(value).some((character) => {
        const code = character.codePointAt(0) ?? 0
        return code < 0x20 || code === 0x7f
      })) {
        editorError.value = t('admin.settings.gatewayForwarding.codexErrorMessages.singleLineRequired')
        return
      }
      if (item.auto_switch_allowed) draftSwitches.value[item.key] = editorAutoSwitch.value
      if (!value) {
        delete draftOverrides.value[item.key]
      } else {
        draftOverrides.value[item.key] = value
      }
      cancelEditing()
    }

    function restoreOne(key: string) {
      delete draftOverrides.value[key]
      if (editingKey.value === key) cancelEditing()
    }

    function restoreAll() {
      const next: Record<string, string | null> = {}
      for (const item of items.value) {
        if (draftOverrides.value[item.key]) next[item.key] = null
      }
      draftOverrides.value = next
    }

    function resetDraft() {
      draftSwitches.value = Object.fromEntries(items.value.map(item => [item.key, item.auto_switch]))
      draftOverrides.value = { ...baselineOverrides.value }
      customEnabled.value = baselineCustomEnabled.value
      modeTouched.value = false
      conflict.value = false
      cancelEditing()
    }

    async function save() {
      if (!snapshot.value || !dirty.value) return
      saving.value = true
      errorText.value = ''
      conflict.value = false
      const changes: Record<string, string | null> = {}
      const keys = new Set([...Object.keys(baselineOverrides.value), ...Object.keys(draftOverrides.value)])
      for (const key of keys) {
        const before = baselineOverrides.value[key] || null
        const after = draftOverrides.value[key] || null
        if (before !== after) changes[key] = after
      }
      try {
        applySnapshot(await patchCodexErrorMessages({
          revision: snapshot.value.revision,
          custom_enabled: saveEnablesCustom.value ? true : customEnabled.value,
          changes,
          ...(Object.keys(switchChanges.value).length && { auto_switch: switchChanges.value }),
        }))
      } catch (error: any) {
        if (error?.status === 409) {
          conflict.value = true
        } else {
          errorText.value = t('admin.settings.gatewayForwarding.codexErrorMessages.saveFailed')
        }
      } finally {
        saving.value = false
      }
    }

    function openDialog() {
      dialogOpen.value = true
    }

    function closeDialog() {
      dialogOpen.value = false
    }

    onMounted(load)

    return { t, openDialog, closeDialog, resetDraft, restoreAll, load, save, reasonLabel, effectiveMessage, sourceLabel, startEditing, restoreOne, cancelEditing, applyEditing, customEnabled, customCount, dialogOpen, errorText, saving, dirty, saveButtonLabel, modeTouched, groupOptions, groupFilter, search, onlyCustom, onlyAutoSwitch, editorAutoSwitch, draftSwitches, conflict, filteredItems, draftOverrides, editorError, editorText, editorCodePoints, editingKey }
  }, props)
  const { t, openDialog, closeDialog, resetDraft, restoreAll, load, save, reasonLabel, effectiveMessage, sourceLabel, startEditing, restoreOne, cancelEditing, applyEditing, customEnabled, customCount, dialogOpen, errorText, saving, dirty, saveButtonLabel, modeTouched, groupOptions, groupFilter, search, onlyCustom, onlyAutoSwitch, editorAutoSwitch, draftSwitches, conflict, filteredItems, draftOverrides, editorError, editorText, editorCodePoints, editingKey } = $s
  return (
    <>
      <section className={cls("mt-6 rounded-lg border border-[var(--border-color)] p-4 sm:p-5", props.className)}
              data-testid="codex-error-messages-panel">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold">{t('admin.settings.gatewayForwarding.codexErrorMessages.title')}</h3>
                  <p className="mt-1 max-w-3xl text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.description')}</p>
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs surface-muted">
                    <span className="badge" data-testid="codex-error-messages-mode">
                      {customEnabled.value ? t('admin.settings.gatewayForwarding.codexErrorMessages.customOn') : t('admin.settings.gatewayForwarding.codexErrorMessages.customOff')}
                    </span>
                    <span>
                      {t('admin.settings.gatewayForwarding.codexErrorMessages.customCount', { count: customCount.value })}
                    </span>
                  </p>
                </div>
                <button className="btn btn-secondary shrink-0" type="button" data-testid="codex-error-messages-open" onClick={openDialog}>{t('admin.settings.gatewayForwarding.codexErrorMessages.configure')}</button>
              </div>
              <BaseDialog open={dialogOpen.value}
                title={t('admin.settings.gatewayForwarding.codexErrorMessages.title')}
                width="extra-wide"
                closeOnClickOutside={false}
                onClose={closeDialog}
                footer={<Fragment><div className="flex w-full flex-wrap items-center justify-between gap-3">
                    <span className="text-xs surface-muted">{errorText.value}</span>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-secondary" type="button" disabled={saving.value} onClick={resetDraft}>{t('admin.settings.gatewayForwarding.codexErrorMessages.discard')}</button>
                      <button className="btn btn-secondary" type="button" disabled={saving.value || !customCount.value} onClick={restoreAll}>{t('admin.settings.gatewayForwarding.codexErrorMessages.restoreAll')}</button>
                      <button className="btn btn-secondary" type="button" disabled={saving.value} onClick={load}>{t('admin.settings.gatewayForwarding.codexErrorMessages.reload')}</button>
                      <button className="btn btn-primary"
                        type="button"
                        disabled={saving.value || !dirty.value}
                        data-testid="codex-error-messages-save"
                        onClick={save}>{saveButtonLabel.value}</button>
                    </div>
                  </div></Fragment>}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.description')}</p>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.customEnabled')}</span>
                      <Toggle id="codex-error-messages-custom-enabled"
                        data-testid="codex-error-messages-custom-enabled"
                        modelValue={customEnabled.value}
                        onChange={(v: any) => { customEnabled.value = v; modeTouched.value = true }} />
                    </div>
                  </div>
                  <div className="filter-bar">
                    <div className="filter-field">
                      <Select className="w-full"
                        options={groupOptions.value}
                        data-testid="codex-error-messages-group"
                        value={groupFilter.value}
                        onChange={(v: any) => { groupFilter.value = v }} />
                    </div>
                    <div className="filter-field">
                      <input className="input w-full"
                        type="search"
                        placeholder={t('admin.settings.gatewayForwarding.codexErrorMessages.searchPlaceholder')}
                        data-testid="codex-error-messages-search"
                        value={search.value ?? ''}
                        onChange={($event: any) => { search.value = $event.target.value }} />
                    </div>
                    <label className="filter-pair text-xs surface-muted">
                      <input className="h-4 w-4"
                        type="checkbox"
                        checked={chkChecked(onlyCustom.value, undefined, undefined)}
                        onChange={($event: any) => { onlyCustom.value = chkNext(onlyCustom.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('admin.settings.gatewayForwarding.codexErrorMessages.onlyCustom')}
                    </label>
                    <label className="filter-pair text-xs surface-muted">
                      <input className="h-4 w-4"
                        type="checkbox"
                        data-testid="codex-only-auto-switch"
                        checked={chkChecked(onlyAutoSwitch.value, undefined, undefined)}
                        onChange={($event: any) => { onlyAutoSwitch.value = chkNext(onlyAutoSwitch.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('admin.settings.gatewayForwarding.codexErrorMessages.onlyAutoSwitch')}
                    </label>
                    <span className="text-xs surface-muted">
                      {t('admin.settings.gatewayForwarding.codexErrorMessages.customCount', { count: customCount.value })}
                    </span>
                  </div>
                  {conflict.value ? <p className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-200"
                      data-testid="codex-error-messages-conflict">
                      <span>{t('admin.settings.gatewayForwarding.codexErrorMessages.conflict')}</span>
                      <button className="table-action" type="button" data-testid="codex-error-messages-conflict-reload" onClick={load}>{t('admin.settings.gatewayForwarding.codexErrorMessages.conflictReload')}</button>
                    </p> : null}
                  <div className="record-table-scroll">
                    <table className="record-table w-full text-left text-xs">
                      <thead className="surface-muted">
                        <tr>
                          <th className="px-2 py-2 font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.reason')}</th>
                          <th className="px-2 py-2 font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.key')}</th>
                          <th className="px-2 py-2 font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.code')}</th>
                          <th className="px-2 py-2 font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.effective')}</th>
                          <th className="px-2 py-2 font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.source')}</th>
                          <th className="px-2 py-2 font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.autoSwitch')}</th>
                          <th className="px-2 py-2 font-medium"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {vFor(filteredItems.value, (item) => (<Fragment key={item.key}><tr className="record-row-parent border-t border-[var(--border-color)] align-top">
                            <td className="px-2 py-2">{reasonLabel(item)}</td>
                            <td className="px-2 py-2 font-mono text-[11px]">{item.key}</td>
                            <td className="px-2 py-2 font-mono text-[11px]">{item.public_code || '—'}</td>
                            <td className="px-2 py-2">
                              <div>{effectiveMessage(item)}</div>
                              {draftOverrides.value[item.key] ? <div className="mt-1 text-[11px] surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.customDraft')}</div> : null}
                            </td>
                            <td className="px-2 py-2"><span className="badge">{sourceLabel(item)}</span></td>
                            <td className="px-2 py-2">
                              {item.auto_switch_allowed ? <span className={cls({ 'text-emerald-600 dark:text-emerald-400': draftSwitches.value[item.key] })}>
                                {draftSwitches.value[item.key] ? t('admin.settings.gatewayForwarding.codexErrorMessages.switchOn') : t('admin.settings.gatewayForwarding.codexErrorMessages.switchOff')}
                              </span> : <span>—</span>}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button className="table-action" type="button" onClick={() => startEditing(item)}>{t('admin.settings.gatewayForwarding.codexErrorMessages.edit')}</button>
                              {draftOverrides.value[item.key] ? <button className="table-action ml-2" type="button" onClick={() => restoreOne(item.key)}>{t('admin.settings.gatewayForwarding.codexErrorMessages.restore')}</button> : null}
                            </td>
                          </tr>{editingKey.value === item.key ? <tr className="record-row-leaf border-t border-[var(--border-color)]">
                              <td className="px-2 py-3" colSpan={7}>
                                <div className="grid gap-3 lg:grid-cols-2">
                                  <div>
                                    <div className="mb-1 text-[11px] font-medium surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.defaultText')}</div>
                                    <p className="rounded-lg border border-[var(--border-color)] p-2">{item.default_message}</p>
                                  </div>
                                  <div>
                                    <div className="mb-1 text-[11px] font-medium surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.customText')}</div>
                                    <textarea className="input min-h-20 w-full"
                                      placeholder={t('admin.settings.gatewayForwarding.codexErrorMessages.customPlaceholder')}
                                      data-testid="codex-error-messages-editor"
                                      onInput={() => editorError.value = ''}
                                      value={editorText.value ?? ''}
                                      onChange={($event: any) => { editorText.value = $event.target.value }}></textarea>
                                    <p className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] surface-muted">
                                      <span>{t('admin.settings.gatewayForwarding.codexErrorMessages.editorHint')}</span>
                                      <span className={cls(editorError.value ? 'text-rose-400' : '')} data-testid="codex-error-messages-counter">
                                        {t('admin.settings.gatewayForwarding.codexErrorMessages.counter', { count: editorCodePoints.value })}
                                      </span>
                                    </p>
                                    {editorError.value ? <p className="mt-1 text-[11px] text-rose-400">{editorError.value}</p> : null}
                                  </div>
                                </div>
                                {item.auto_switch_allowed ? <div className="mt-3 flex items-center justify-between gap-3">
                                  <div>
                                    <label htmlFor="codex-auto-switch" className="font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.autoSwitch')}</label>
                                    <p id="codex-auto-switch-hint" className="mt-1 surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.autoSwitchHint')}</p>
                                  </div>
                                  <Toggle id="codex-auto-switch" data-testid="codex-auto-switch" aria-describedby="codex-auto-switch-hint"
                                    modelValue={editorAutoSwitch.value}
                                    onChange={(v: any) => { editorAutoSwitch.value = v }} />
                                </div> : null}
                                <div className="mt-3 flex flex-wrap justify-end gap-2">
                                  <button className="btn btn-secondary" type="button" onClick={cancelEditing}>{t('admin.settings.gatewayForwarding.codexErrorMessages.cancel')}</button>
                                  <button className="btn btn-primary" type="button" onClick={() => applyEditing(item)}>{t('admin.settings.gatewayForwarding.codexErrorMessages.apply')}</button>
                                </div>
                              </td>
                            </tr> : null}</Fragment>))}
                        {filteredItems.value.length === 0 ? <tr>
                            <td className="px-2 py-6 text-center surface-muted" colSpan={7}>{t('admin.settings.gatewayForwarding.codexErrorMessages.empty')}</td>
                          </tr> : null}
                      </tbody>
                    </table>
                  </div>
                </div>
              </BaseDialog>
            </section>
    </>
  )
}
