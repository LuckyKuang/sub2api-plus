/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { adminAPI } from '@/api'
import type { BlacklistedEmailUser } from '@/api/admin/users'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { mergeIntoBlacklist, parseBlacklistInput } from '@/utils/registrationEmailBlacklist'
import { Icon } from '@/components/common/Icon'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { ConfirmDialog } from '@/components/common/overlay'

export default function RegistrationEmailBlacklistEditor(props: any) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const VISIBLE_LIMIT = 200
  const INVALID_SAMPLE_LIMIT = 10
  const DISABLE_BATCH_SIZE = 1000

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [savedEmails, setSavedEmails] = useState<string[]>([])
  const [maxEntries, setMaxEntries] = useState(20000)

  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [bulkInput, setBulkInput] = useState('')
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false)
  const [addResult, setAddResult] = useState<{ added: number; duplicates: number; invalid: string[] } | null>(null)

  const [checking, setChecking] = useState(false)
  const [disableDialogOpen, setDisableDialogOpen] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const [matchedUsers, setMatchedUsers] = useState<BlacklistedEmailUser[]>([])

  const savedSet = new Set(savedEmails)
  const draftSet = new Set(draft)
  const pendingAdded = draft.filter((email) => !savedSet.has(email)).length
  const pendingRemoved = savedEmails.filter((email) => !draftSet.has(email)).length
  const dirty = pendingAdded > 0 || pendingRemoved > 0

  const filtered = (() => {
    const keyword = search.trim().toLowerCase()
    if (!keyword) {
      return draft
    }
    return draft.filter((email) => email.includes(keyword))
  })()
  const visible = filtered.slice(0, VISIBLE_LIMIT)
  const invalidSample = (() => {
    const invalid = addResult?.invalid ?? []
    const sample = invalid.slice(0, INVALID_SAMPLE_LIMIT).join(', ')
    return invalid.length > INVALID_SAMPLE_LIMIT ? `${sample} …` : sample
  })()

  function formatCount(value: number): string {
    return value.toLocaleString(locale)
  }

  async function load() {
    setLoading(true)
    setLoadError(false)
    try {
      const result = await adminAPI.settings.getRegistrationEmailBlacklist()
      setSavedEmails(result.emails ?? [])
      if (result.max > 0) {
        setMaxEntries(result.max)
      }
    } catch (error) {
      setLoadError(true)
      console.error('Failed to load registration email blacklist:', error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function openEditor() {
    setDraft([...savedEmails])
    setBulkInput('')
    setSearch('')
    setAddResult(null)
    setEditorOpen(true)
  }

  function closeEditor() {
    if (saving) {
      return
    }
    if (dirty) {
      setDiscardConfirmOpen(true)
      return
    }
    setEditorOpen(false)
  }

  function discardDraft() {
    setDiscardConfirmOpen(false)
    setEditorOpen(false)
  }

  function addBulk() {
    const parsed = parseBlacklistInput(bulkInput)
    const merged = mergeIntoBlacklist(draft, parsed.valid)
    setDraft(merged.list)
    setAddResult({
      added: merged.added.length,
      duplicates: parsed.duplicates + merged.duplicates,
      invalid: parsed.invalid
    })
    setBulkInput(parsed.invalid.join('\n'))
    setSearch('')
  }

  function removeEmail(email: string) {
    setDraft(prev => prev.filter((item) => item !== email))
  }

  function clearDraft() {
    setDraft([])
    setSearch('')
  }

  async function save() {
    setSaving(true)
    let added: string[] = []
    try {
      const result = await adminAPI.settings.updateRegistrationEmailBlacklist(draft)
      const nextEmails = result.emails ?? []
      setSavedEmails(nextEmails)
      added = result.added ?? []
      useAppStore.getState().showSuccess(
        t('admin.settings.registration.emailBlacklist.saved', { count: formatCount(nextEmails.length) })
      )
      setEditorOpen(false)
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('common.error')))
      return
    } finally {
      setSaving(false)
    }
    if (added.length > 0) {
      await checkRegisteredUsers(added, { silentWhenNone: true })
    }
  }

  async function checkRegisteredUsers(emails: string[], options: { silentWhenNone?: boolean } = {}) {
    if (emails.length === 0) {
      return
    }
    setChecking(true)
    try {
      const result = await adminAPI.users.findBlacklistedEmailUsers(emails)
      const items = result.items ?? []
      setMatchedUsers(items)
      if (items.length > 0) {
        setDisableDialogOpen(true)
      } else if (!options.silentWhenNone) {
        useAppStore.getState().showInfo(t('admin.settings.registration.emailBlacklist.noActiveMatches'))
      }
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('common.error')))
    } finally {
      setChecking(false)
    }
  }

  function closeDisableDialog() {
    if (disabling) {
      return
    }
    setDisableDialogOpen(false)
  }

  // 分批提交；失败时弹窗只保留尚未提交的用户，重试从断点继续（已禁用的用户后端会跳过）。
  async function disableMatchedUsers() {
    setDisabling(true)
    let affected = 0
    try {
      let remaining = matchedUsers
      while (remaining.length > 0) {
        const batch = remaining.slice(0, DISABLE_BATCH_SIZE)
        const result = await adminAPI.users.batchDisable(batch.map((user) => user.id))
        affected += result.affected
        remaining = remaining.slice(batch.length)
        setMatchedUsers(remaining)
      }
      useAppStore.getState().showSuccess(
        t('admin.settings.registration.emailBlacklist.disabled', { count: formatCount(affected) })
      )
      setDisableDialogOpen(false)
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('common.error')))
    } finally {
      setDisabling(false)
    }
  }

  return (
    <>
      <div className={cls("border-t border-[var(--surface-edge)] pt-4", props.className)} data-testid="email-blacklist-editor">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <label className="font-medium text-gray-900 dark:text-white">{t('admin.settings.registration.emailBlacklist.title')}</label>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t('admin.settings.registration.emailBlacklist.hint')}</p>
            <p className="mt-2 text-sm" data-testid="email-blacklist-summary">
              {loading ? <span className="text-gray-500 dark:text-gray-400">{t('common.loading')}</span> : loadError ? <span className="text-red-600 dark:text-red-400">
                {t('admin.settings.registration.emailBlacklist.loadFailed')}
                {" "}
                <button className="ml-2 underline" type="button" onClick={load}>{t('admin.settings.registration.emailBlacklist.retry')}</button>
              </span> : <span className="text-gray-700 dark:text-gray-300">
                {t('admin.settings.registration.emailBlacklist.count', { count: formatCount(savedEmails.length) })}
              </span>}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button className="btn btn-secondary btn-sm"
              type="button"
              disabled={loading || loadError || savedEmails.length === 0 || checking}
              data-testid="email-blacklist-check"
              onClick={() => checkRegisteredUsers(savedEmails)}>
              <Icon className="mr-1" name="search" size="sm" />
              {" "}
              {t('admin.settings.registration.emailBlacklist.checkUsers')}
            </button>
            <button className="btn btn-primary btn-sm"
              type="button"
              disabled={loading || loadError || checking}
              data-testid="email-blacklist-edit"
              onClick={openEditor}>{t('admin.settings.registration.emailBlacklist.edit')}</button>
          </div>
        </div>
        <BaseDialog open={editorOpen}
          title={t('admin.settings.registration.emailBlacklist.editorTitle')}
          width="wide"
          closeOnEscape={false}
          onClose={closeEditor}
          footer={<Fragment><div className="flex justify-end gap-3">
            <button className="btn btn-secondary" type="button" disabled={saving} onClick={closeEditor}>{t('common.cancel')}</button>
            <button className="btn btn-primary"
              type="button"
              disabled={saving || !dirty || draft.length > maxEntries}
              data-testid="email-blacklist-save"
              onClick={save}>{saving ? t('common.saving') : t('admin.settings.registration.emailBlacklist.save')}</button>
          </div></Fragment>}>
          <div className="space-y-5">
            <section>
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="email-blacklist-bulk">{t('admin.settings.registration.emailBlacklist.bulkLabel')}</label>
              <textarea className="input mt-2 w-full font-mono text-sm"
                id="email-blacklist-bulk"
                rows={5}
                placeholder={t('admin.settings.registration.emailBlacklist.bulkPlaceholder')}
                data-testid="email-blacklist-bulk-input"
                value={bulkInput ?? ''}
                onChange={($event: any) => setBulkInput($event.target.value)}></textarea>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button className="btn btn-secondary btn-sm"
                  type="button"
                  disabled={!bulkInput.trim()}
                  data-testid="email-blacklist-bulk-add"
                  onClick={addBulk}>
                  <Icon className="mr-1" name="plus" size="sm" />
                  {" "}
                  {t('admin.settings.registration.emailBlacklist.bulkAdd')}
                </button>
                {addResult ? <span className="text-sm text-gray-600 dark:text-gray-400" data-testid="email-blacklist-add-result">
                  {t('admin.settings.registration.emailBlacklist.addResult', {
                    added: formatCount(addResult.added),
                    duplicates: formatCount(addResult.duplicates)
                  })}
                </span> : null}
              </div>
              {addResult && addResult.invalid.length > 0 ? <p className="mt-2 break-all text-sm text-amber-600 dark:text-amber-400" data-testid="email-blacklist-invalid">
                {t('admin.settings.registration.emailBlacklist.invalidResult', {
                  count: formatCount(addResult.invalid.length),
                  sample: invalidSample
                })}
              </p> : null}
            </section>
            <section>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {t('admin.settings.registration.emailBlacklist.listLabel', { count: formatCount(draft.length) })}
                  {" "}
                  {pendingAdded > 0 || pendingRemoved > 0 ? <span className="ml-2 font-normal text-primary-600 dark:text-primary-400" data-testid="email-blacklist-pending">
                    {t('admin.settings.registration.emailBlacklist.pending', {
                      added: formatCount(pendingAdded),
                      removed: formatCount(pendingRemoved)
                    })}
                  </span> : null}
                </div>
                <div className="flex items-center gap-2">
                  <input className="input w-full text-sm sm:w-64"
                    type="search"
                    placeholder={t('admin.settings.registration.emailBlacklist.searchPlaceholder')}
                    data-testid="email-blacklist-search"
                    value={search ?? ''}
                    onChange={($event: any) => setSearch($event.target.value)} />
                  <button className="btn btn-secondary btn-sm shrink-0"
                    type="button"
                    disabled={draft.length === 0}
                    data-testid="email-blacklist-clear"
                    onClick={clearDraft}>{t('admin.settings.registration.emailBlacklist.clear')}</button>
                </div>
              </div>
              <div className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-[var(--surface-edge)]">
                {draft.length === 0 ? <p className="p-4 text-sm text-gray-500 dark:text-gray-400">{t('admin.settings.registration.emailBlacklist.empty')}</p> : filtered.length === 0 ? <p className="p-4 text-sm text-gray-500 dark:text-gray-400">{t('admin.settings.registration.emailBlacklist.noMatch')}</p> : <ul className="divide-y divide-[var(--surface-edge)]">
                  {visible.map((email) => (<li className="flex items-center justify-between gap-3 px-3 py-1.5" data-testid="email-blacklist-row" key={email}>
                    <span className="min-w-0 truncate font-mono text-sm text-gray-800 dark:text-gray-200" title={email}>
                      {email}
                      {" "}
                      {!savedSet.has(email) ? <span className="ml-2 rounded bg-primary-50 px-1.5 py-0.5 font-sans text-xs text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{t('admin.settings.registration.emailBlacklist.newTag')}</span> : null}
                    </span>
                    <button className="shrink-0 rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-dark-700 dark:hover:text-red-400"
                      type="button"
                      title={t('admin.settings.registration.emailBlacklist.remove')}
                      aria-label={t('admin.settings.registration.emailBlacklist.remove')}
                      onClick={() => removeEmail(email)}><Icon name="x" size="sm" /></button>
                  </li>))}
                </ul>}
              </div>
              {filtered.length > VISIBLE_LIMIT ? <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                {t('admin.settings.registration.emailBlacklist.truncated', { limit: VISIBLE_LIMIT, total: formatCount(filtered.length) })}
              </p> : null}
              {draft.length > maxEntries ? <p className="mt-2 text-sm text-red-600 dark:text-red-400" data-testid="email-blacklist-too-many">
                {t('admin.settings.registration.emailBlacklist.tooMany', { max: formatCount(maxEntries) })}
              </p> : null}
            </section>
          </div>
        </BaseDialog>
        <ConfirmDialog open={discardConfirmOpen}
          title={t('admin.settings.registration.emailBlacklist.discardTitle')}
          message={t('admin.settings.registration.emailBlacklist.discardMessage', {
            added: formatCount(pendingAdded),
            removed: formatCount(pendingRemoved)
          })}
          confirmText={t('admin.settings.registration.emailBlacklist.discardConfirm')}
          cancelText={t('admin.settings.registration.emailBlacklist.discardCancel')}
          danger
          onConfirm={discardDraft}
          onClose={() => setDiscardConfirmOpen(false)} />
        <BaseDialog open={disableDialogOpen}
          title={t('admin.settings.registration.emailBlacklist.disableTitle')}
          width="normal"
          zIndex={60}
          onClose={closeDisableDialog}
          footer={<Fragment><div className="flex justify-end gap-3">
            <button className="btn btn-secondary" type="button" disabled={disabling} onClick={closeDisableDialog}>{t('admin.settings.registration.emailBlacklist.disableLater')}</button>
            <button className="btn btn-danger"
              type="button"
              disabled={disabling}
              data-testid="email-blacklist-disable-confirm"
              onClick={disableMatchedUsers}>
              {t('admin.settings.registration.emailBlacklist.disableConfirm', { count: formatCount(matchedUsers.length) })}
            </button>
          </div></Fragment>}>
          <div className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t('admin.settings.registration.emailBlacklist.disableMessage', { count: formatCount(matchedUsers.length) })}
            </p>
            <ul className="max-h-72 divide-y divide-[var(--surface-edge)] overflow-y-auto rounded-lg border border-[var(--surface-edge)]"
              data-testid="email-blacklist-matched-users">
              {matchedUsers.map((user) => (<li className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm" key={user.id}>
                <span className="min-w-0 truncate font-mono text-gray-800 dark:text-gray-200" title={user.email}>{user.email}</span>
                <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{user.username ? <Fragment>{user.username}{" · "}</Fragment> : null}#{user.id}</span>
              </li>))}
            </ul>
          </div>
        </BaseDialog>
      </div>
    </>
  )
}
