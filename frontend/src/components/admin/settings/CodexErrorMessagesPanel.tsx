/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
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
  const { t } = useTranslation()

  const [snapshot, setSnapshot] = useState<CodexPublicErrorSnapshot | null>(null)
  const [baselineOverrides, setBaselineOverrides] = useState<Record<string, string | null>>({})
  const [draftOverrides, setDraftOverrides] = useState<Record<string, string | null>>({})
  const [customEnabled, setCustomEnabled] = useState(false)
  const [baselineCustomEnabled, setBaselineCustomEnabled] = useState(false)
  const [modeTouched, setModeTouched] = useState(false)
  const [, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [errorText, setErrorText] = useState('')
  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('all')
  const [onlyCustom, setOnlyCustom] = useState(false)
  const [onlyAutoSwitch, setOnlyAutoSwitch] = useState(false)
  const [editorAutoSwitch, setEditorAutoSwitch] = useState(false)
  const [draftSwitches, setDraftSwitches] = useState<Record<string, boolean>>({})
  const [editingKey, setEditingKey] = useState('')
  const [editorText, setEditorText] = useState('')
  const [editorError, setEditorError] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)

  const groupOptions = [
    { value: 'all', label: t('admin.settings.gatewayForwarding.codexErrorMessages.allGroups') },
    { value: 'request', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupRequest') },
    { value: 'service', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupService') },
    { value: 'transport', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupTransport') },
    { value: 'media', label: t('admin.settings.gatewayForwarding.codexErrorMessages.groupMedia') },
  ]

  const items: CodexPublicErrorItem[] = snapshot?.items ?? []

  function reasonLabel(item: CodexPublicErrorItem) {
    const path = `admin.settings.gatewayForwarding.codexErrorMessages.reasons.${item.key}`
    const label = t(path)
    return label === path ? item.key : label
  }

  const filteredItems = (() => {
    const needle = search.trim().toLowerCase()
    return items.filter((item) => {
      if (groupFilter !== 'all' && item.group !== groupFilter) return false
      if (onlyCustom && !draftOverrides[item.key]) return false
      if (onlyAutoSwitch && !draftSwitches[item.key]) return false
      if (!needle) return true
      return (
        item.key.toLowerCase().includes(needle) ||
        (item.public_code || '').toLowerCase().includes(needle) ||
        reasonLabel(item).toLowerCase().includes(needle) ||
        item.default_message.toLowerCase().includes(needle) ||
        effectiveMessage(item).toLowerCase().includes(needle)
      )
    })
  })()

  const customCount = Object.values(draftOverrides).filter(Boolean).length

  const switchChanges: Record<string, boolean> = Object.fromEntries(items
    .filter(item => item.auto_switch_allowed && item.auto_switch !== draftSwitches[item.key])
    .map(item => [item.key, draftSwitches[item.key]]))

  const dirty = (() => {
    if (Object.keys(switchChanges).length) return true
    if (customEnabled !== baselineCustomEnabled) return true
    const keys = new Set([...Object.keys(baselineOverrides), ...Object.keys(draftOverrides)])
    for (const key of keys) {
      if ((baselineOverrides[key] || null) !== (draftOverrides[key] || null)) return true
    }
    return false
  })()

  const saveEnablesCustom = (() => {
    if (modeTouched || baselineCustomEnabled) return false
    const keys = new Set([...Object.keys(baselineOverrides), ...Object.keys(draftOverrides)])
    for (const key of keys) {
      const before = baselineOverrides[key] || null
      const after = draftOverrides[key] || null
      if (after && after !== before) return true
    }
    return false
  })()

  const saveButtonLabel = saving
    ? t('admin.settings.gatewayForwarding.codexErrorMessages.saving')
    : saveEnablesCustom
      ? t('admin.settings.gatewayForwarding.codexErrorMessages.saveAndEnable')
      : t('admin.settings.gatewayForwarding.codexErrorMessages.save')

  function effectiveMessage(item: CodexPublicErrorItem) {
    const custom = draftOverrides[item.key]
    return customEnabled && custom ? custom : item.default_message
  }

  function sourceLabel(item: CodexPublicErrorItem) {
    const draft = draftOverrides[item.key]
    if (draft) {
      return customEnabled
        ? t('admin.settings.gatewayForwarding.codexErrorMessages.sourceCustom')
        : t('admin.settings.gatewayForwarding.codexErrorMessages.sourceCustomInactive')
    }
    return t('admin.settings.gatewayForwarding.codexErrorMessages.sourceDefault')
  }

  function cancelEditing() {
    setEditingKey('')
    setEditorText('')
    setEditorError('')
  }

  function applySnapshot(next: CodexPublicErrorSnapshot) {
    setSnapshot(next)
    cancelEditing()
    setDraftSwitches(Object.fromEntries(next.items.map(item => [item.key, item.auto_switch])))
    setBaselineCustomEnabled(next.custom_enabled)
    setCustomEnabled(next.custom_enabled)
    setModeTouched(false)
    const overrides: Record<string, string | null> = {}
    for (const item of next.items) {
      if (item.custom_message) overrides[item.key] = item.custom_message
    }
    setBaselineOverrides({ ...overrides })
    setDraftOverrides({ ...overrides })
    setConflict(false)
    setEditorError('')
  }

  async function load() {
    setLoading(true)
    setErrorText('')
    try {
      applySnapshot(await getCodexErrorMessages())
    } catch {
      setErrorText(t('admin.settings.gatewayForwarding.codexErrorMessages.loadFailed'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const editorCodePoints = Array.from(editorText).length

  function startEditing(item: CodexPublicErrorItem) {
    setEditingKey(item.key)
    setEditorAutoSwitch(draftSwitches[item.key] ?? false)
    setEditorText(draftOverrides[item.key] || '')
    setEditorError('')
  }

  function applyEditing(item: CodexPublicErrorItem) {
    const value = editorText.trim()
    if ([...value].length > 500) {
      setEditorError(t('admin.settings.gatewayForwarding.codexErrorMessages.limitExceeded'))
      return
    }
    if (Array.from(value).some((character) => {
      const code = character.codePointAt(0) ?? 0
      return code < 0x20 || code === 0x7f
    })) {
      setEditorError(t('admin.settings.gatewayForwarding.codexErrorMessages.singleLineRequired'))
      return
    }
    if (item.auto_switch_allowed) setDraftSwitches(prev => ({ ...prev, [item.key]: editorAutoSwitch }))
    if (!value) {
      setDraftOverrides(prev => {
        const next = { ...prev }
        delete next[item.key]
        return next
      })
    } else {
      setDraftOverrides(prev => ({ ...prev, [item.key]: value }))
    }
    cancelEditing()
  }

  function restoreOne(key: string) {
    setDraftOverrides(prev => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    if (editingKey === key) cancelEditing()
  }

  function restoreAll() {
    const next: Record<string, string | null> = {}
    for (const item of items) {
      if (draftOverrides[item.key]) next[item.key] = null
    }
    setDraftOverrides(next)
  }

  function resetDraft() {
    setDraftSwitches(Object.fromEntries(items.map(item => [item.key, item.auto_switch])))
    setDraftOverrides({ ...baselineOverrides })
    setCustomEnabled(baselineCustomEnabled)
    setModeTouched(false)
    setConflict(false)
    cancelEditing()
  }

  async function save() {
    if (!snapshot || !dirty) return
    setSaving(true)
    setErrorText('')
    setConflict(false)
    const changes: Record<string, string | null> = {}
    const keys = new Set([...Object.keys(baselineOverrides), ...Object.keys(draftOverrides)])
    for (const key of keys) {
      const before = baselineOverrides[key] || null
      const after = draftOverrides[key] || null
      if (before !== after) changes[key] = after
    }
    try {
      applySnapshot(await patchCodexErrorMessages({
        revision: snapshot.revision,
        custom_enabled: saveEnablesCustom ? true : customEnabled,
        changes,
        ...(Object.keys(switchChanges).length && { auto_switch: switchChanges }),
      }))
    } catch (error: any) {
      if (error?.status === 409) {
        setConflict(true)
      } else {
        setErrorText(t('admin.settings.gatewayForwarding.codexErrorMessages.saveFailed'))
      }
    } finally {
      setSaving(false)
    }
  }

  function openDialog() {
    setDialogOpen(true)
  }

  function closeDialog() {
    setDialogOpen(false)
  }

  return (
    <>
      <section className={cls("mt-6 surface-subcard p-4 sm:p-5", props.className)}
        data-testid="codex-error-messages-panel">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold">{t('admin.settings.gatewayForwarding.codexErrorMessages.title')}</h3>
            <p className="mt-1 max-w-3xl text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.description')}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs surface-muted">
              <span className={'badge ' + (customEnabled ? 'badge-success' : 'badge-gray')} data-testid="codex-error-messages-mode">
                {customEnabled ? t('admin.settings.gatewayForwarding.codexErrorMessages.customOn') : t('admin.settings.gatewayForwarding.codexErrorMessages.customOff')}
              </span>
              <span>
                {t('admin.settings.gatewayForwarding.codexErrorMessages.customCount', { count: customCount })}
              </span>
            </p>
          </div>
          <button className="btn btn-secondary shrink-0" type="button" data-testid="codex-error-messages-open" onClick={openDialog}>{t('admin.settings.gatewayForwarding.codexErrorMessages.configure')}</button>
        </div>
        <BaseDialog open={dialogOpen}
          title={t('admin.settings.gatewayForwarding.codexErrorMessages.title')}
          width="extra-wide"
          closeOnClickOutside={false}
          onClose={closeDialog}
          footer={<Fragment><div className="flex w-full flex-wrap items-center justify-between gap-3">
            <span className="text-xs surface-muted">{errorText}</span>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary" type="button" disabled={saving} onClick={resetDraft}>{t('admin.settings.gatewayForwarding.codexErrorMessages.discard')}</button>
              <button className="btn btn-secondary" type="button" disabled={saving || !customCount} onClick={restoreAll}>{t('admin.settings.gatewayForwarding.codexErrorMessages.restoreAll')}</button>
              <button className="btn btn-secondary" type="button" disabled={saving} onClick={load}>{t('admin.settings.gatewayForwarding.codexErrorMessages.reload')}</button>
              <button className="btn btn-primary"
                type="button"
                disabled={saving || !dirty}
                data-testid="codex-error-messages-save"
                onClick={save}>{saveButtonLabel}</button>
            </div>
          </div></Fragment>}>
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="min-w-0 flex-1 text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.description')}</p>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-xs surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.customEnabled')}</span>
                <Toggle id="codex-error-messages-custom-enabled"
                  data-testid="codex-error-messages-custom-enabled"
                  modelValue={customEnabled}
                  onChange={(v: any) => { setCustomEnabled(v); setModeTouched(true) }} />
              </div>
            </div>
            <div className="filter-bar">
              <div className="filter-field">
                <span className="input-label">{t('common.group')}</span>
                <Select className="w-full"
                  options={groupOptions}
                  data-testid="codex-error-messages-group"
                  value={groupFilter}
                  onChange={(v: any) => setGroupFilter(v)} />
              </div>
              <div className="filter-field">
                <span className="input-label">{t('common.search')}</span>
                <input className="input w-full"
                  type="search"
                  placeholder={t('admin.settings.gatewayForwarding.codexErrorMessages.searchPlaceholder')}
                  data-testid="codex-error-messages-search"
                  value={search ?? ''}
                  onChange={($event: any) => setSearch($event.target.value)} />
              </div>
              <label className="filter-pair text-xs surface-muted">
                <input className="h-4 w-4"
                  type="checkbox"
                  checked={onlyCustom}
                  onChange={($event: any) => setOnlyCustom($event.target.checked)} />
                {" "}
                {t('admin.settings.gatewayForwarding.codexErrorMessages.onlyCustom')}
              </label>
              <label className="filter-pair text-xs surface-muted">
                <input className="h-4 w-4"
                  type="checkbox"
                  data-testid="codex-only-auto-switch"
                  checked={onlyAutoSwitch}
                  onChange={($event: any) => setOnlyAutoSwitch($event.target.checked)} />
                {" "}
                {t('admin.settings.gatewayForwarding.codexErrorMessages.onlyAutoSwitch')}
              </label>
              <span className="text-xs surface-muted">
                {t('admin.settings.gatewayForwarding.codexErrorMessages.customCount', { count: customCount })}
              </span>
            </div>
            {conflict ? <p className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-200"
              data-testid="codex-error-messages-conflict">
              <span>{t('admin.settings.gatewayForwarding.codexErrorMessages.conflict')}</span>
              <button className="table-action" type="button" data-testid="codex-error-messages-conflict-reload" onClick={load}>{t('admin.settings.gatewayForwarding.codexErrorMessages.conflictReload')}</button>
            </p> : null}
            <div className="record-table-scroll">
              <table className="record-table record-table-cards w-full text-left text-xs">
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
                  {filteredItems.map((item) => (<Fragment key={item.key}><tr className="record-row-parent border-t border-[var(--border-color)] align-top">
                    <td data-label={t('admin.settings.gatewayForwarding.codexErrorMessages.reason')} data-primary className="px-2 py-2">{reasonLabel(item)}</td>
                    <td data-label={t('admin.settings.gatewayForwarding.codexErrorMessages.key')} className="px-2 py-2 font-mono text-[11px]">{item.key}</td>
                    <td data-label={t('admin.settings.gatewayForwarding.codexErrorMessages.code')} className="px-2 py-2 font-mono text-[11px]">{item.public_code || '—'}</td>
                    <td data-label={t('admin.settings.gatewayForwarding.codexErrorMessages.effective')} className="px-2 py-2">
                      <div>{effectiveMessage(item)}</div>
                      {draftOverrides[item.key] ? <div className="mt-1 text-[11px] surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.customDraft')}</div> : null}
                    </td>
                    <td data-label={t('admin.settings.gatewayForwarding.codexErrorMessages.source')} className="px-2 py-2"><span className="badge badge-gray">{sourceLabel(item)}</span></td>
                    <td data-label={t('admin.settings.gatewayForwarding.codexErrorMessages.autoSwitch')} className="px-2 py-2">
                      {item.auto_switch_allowed ? <span className={cls({ 'text-emerald-600 dark:text-emerald-400': draftSwitches[item.key] })}>
                        {draftSwitches[item.key] ? t('admin.settings.gatewayForwarding.codexErrorMessages.switchOn') : t('admin.settings.gatewayForwarding.codexErrorMessages.switchOff')}
                      </span> : <span>—</span>}
                    </td>
                    <td data-actions className="px-2 py-2 text-right">
                      <button className="table-action" type="button" onClick={() => startEditing(item)}>{t('admin.settings.gatewayForwarding.codexErrorMessages.edit')}</button>
                      {draftOverrides[item.key] ? <button className="table-action ml-2" type="button" onClick={() => restoreOne(item.key)}>{t('admin.settings.gatewayForwarding.codexErrorMessages.restore')}</button> : null}
                    </td>
                  </tr>{editingKey === item.key ? <tr className="record-row-leaf border-t border-[var(--border-color)]">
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
                            onInput={() => setEditorError('')}
                            value={editorText ?? ''}
                            onChange={($event: any) => setEditorText($event.target.value)}></textarea>
                          <p className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] surface-muted">
                            <span>{t('admin.settings.gatewayForwarding.codexErrorMessages.editorHint')}</span>
                            <span className={cls(editorError ? 'text-rose-400' : '')} data-testid="codex-error-messages-counter">
                              {t('admin.settings.gatewayForwarding.codexErrorMessages.counter', { count: editorCodePoints })}
                            </span>
                          </p>
                          {editorError ? <p className="mt-1 text-[11px] text-rose-400">{editorError}</p> : null}
                        </div>
                      </div>
                      {item.auto_switch_allowed ? <div className="mt-3 flex items-center justify-between gap-3">
                        <div>
                          <label htmlFor="codex-auto-switch" className="font-medium">{t('admin.settings.gatewayForwarding.codexErrorMessages.autoSwitch')}</label>
                          <p id="codex-auto-switch-hint" className="mt-1 surface-muted">{t('admin.settings.gatewayForwarding.codexErrorMessages.autoSwitchHint')}</p>
                        </div>
                        <Toggle id="codex-auto-switch" data-testid="codex-auto-switch" aria-describedby="codex-auto-switch-hint"
                          modelValue={editorAutoSwitch}
                          onChange={(v: any) => setEditorAutoSwitch(v)} />
                      </div> : null}
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        <button className="btn btn-secondary" type="button" onClick={cancelEditing}>{t('admin.settings.gatewayForwarding.codexErrorMessages.cancel')}</button>
                        <button className="btn btn-primary" type="button" onClick={() => applyEditing(item)}>{t('admin.settings.gatewayForwarding.codexErrorMessages.apply')}</button>
                      </div>
                    </td>
                  </tr> : null}</Fragment>))}
                  {filteredItems.length === 0 ? <tr>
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
