// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/settings/RegistrationEmailBlacklistEditor.vue
import { useSetup, ref, computed, onMounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api'
import type { BlacklistedEmailUser } from '@/api/admin/users'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { mergeIntoBlacklist, parseBlacklistInput } from '@/utils/registrationEmailBlacklist'
import { Icon } from '@/components/common/Icon'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { ConfirmDialog } from '@/components/common/overlay'

export default function RegistrationEmailBlacklistEditor(props: any) {
  const $s = useSetup((props: any) => {


    const VISIBLE_LIMIT = 200
    const INVALID_SAMPLE_LIMIT = 10
    const DISABLE_BATCH_SIZE = 1000

    const { t, locale } = useI18n()
    const appStore = useAppStore()

    const loading = ref(true)
    const loadError = ref(false)
    const savedEmails = ref<string[]>([])
    const maxEntries = ref(20000)

    const editorOpen = ref(false)
    const draft = ref<string[]>([])
    const bulkInput = ref('')
    const search = ref('')
    const saving = ref(false)
    const discardConfirmOpen = ref(false)
    const addResult = ref<{ added: number; duplicates: number; invalid: string[] } | null>(null)

    const checking = ref(false)
    const disableDialogOpen = ref(false)
    const disabling = ref(false)
    const matchedUsers = ref<BlacklistedEmailUser[]>([])

    const savedSet = computed(() => new Set(savedEmails.value))
    const draftSet = computed(() => new Set(draft.value))
    const pendingAdded = computed(() => draft.value.filter((email) => !savedSet.value.has(email)).length)
    const pendingRemoved = computed(() => savedEmails.value.filter((email) => !draftSet.value.has(email)).length)
    const dirty = computed(() => pendingAdded.value > 0 || pendingRemoved.value > 0)

    const filtered = computed(() => {
      const keyword = search.value.trim().toLowerCase()
      if (!keyword) {
        return draft.value
      }
      return draft.value.filter((email) => email.includes(keyword))
    })
    const visible = computed(() => filtered.value.slice(0, VISIBLE_LIMIT))
    const invalidSample = computed(() => {
      const invalid = addResult.value?.invalid ?? []
      const sample = invalid.slice(0, INVALID_SAMPLE_LIMIT).join(', ')
      return invalid.length > INVALID_SAMPLE_LIMIT ? `${sample} …` : sample
    })

    function formatCount(value: number): string {
      return value.toLocaleString(locale.value)
    }

    async function load() {
      loading.value = true
      loadError.value = false
      try {
        const result = await adminAPI.settings.getRegistrationEmailBlacklist()
        savedEmails.value = result.emails ?? []
        if (result.max > 0) {
          maxEntries.value = result.max
        }
      } catch (error) {
        loadError.value = true
        console.error('Failed to load registration email blacklist:', error)
      } finally {
        loading.value = false
      }
    }

    function openEditor() {
      draft.value = [...savedEmails.value]
      bulkInput.value = ''
      search.value = ''
      addResult.value = null
      editorOpen.value = true
    }

    function closeEditor() {
      if (saving.value) {
        return
      }
      if (dirty.value) {
        discardConfirmOpen.value = true
        return
      }
      editorOpen.value = false
    }

    function discardDraft() {
      discardConfirmOpen.value = false
      editorOpen.value = false
    }

    function addBulk() {
      const parsed = parseBlacklistInput(bulkInput.value)
      const merged = mergeIntoBlacklist(draft.value, parsed.valid)
      draft.value = merged.list
      addResult.value = {
        added: merged.added.length,
        duplicates: parsed.duplicates + merged.duplicates,
        invalid: parsed.invalid
      }
      bulkInput.value = parsed.invalid.join('\n')
      search.value = ''
    }

    function removeEmail(email: string) {
      draft.value = draft.value.filter((item) => item !== email)
    }

    function clearDraft() {
      draft.value = []
      search.value = ''
    }

    async function save() {
      saving.value = true
      let added: string[] = []
      try {
        const result = await adminAPI.settings.updateRegistrationEmailBlacklist(draft.value)
        savedEmails.value = result.emails ?? []
        added = result.added ?? []
        appStore.showSuccess(
          t('admin.settings.registration.emailBlacklist.saved', { count: formatCount(savedEmails.value.length) })
        )
        editorOpen.value = false
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('common.error')))
        return
      } finally {
        saving.value = false
      }
      if (added.length > 0) {
        await checkRegisteredUsers(added, { silentWhenNone: true })
      }
    }

    async function checkRegisteredUsers(emails: string[], options: { silentWhenNone?: boolean } = {}) {
      if (emails.length === 0) {
        return
      }
      checking.value = true
      try {
        const result = await adminAPI.users.findBlacklistedEmailUsers(emails)
        matchedUsers.value = result.items ?? []
        if (matchedUsers.value.length > 0) {
          disableDialogOpen.value = true
        } else if (!options.silentWhenNone) {
          appStore.showInfo(t('admin.settings.registration.emailBlacklist.noActiveMatches'))
        }
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('common.error')))
      } finally {
        checking.value = false
      }
    }

    function closeDisableDialog() {
      if (disabling.value) {
        return
      }
      disableDialogOpen.value = false
    }

    // 分批提交；失败时弹窗只保留尚未提交的用户，重试从断点继续（已禁用的用户后端会跳过）。
    async function disableMatchedUsers() {
      disabling.value = true
      let affected = 0
      try {
        while (matchedUsers.value.length > 0) {
          const batch = matchedUsers.value.slice(0, DISABLE_BATCH_SIZE)
          const result = await adminAPI.users.batchDisable(batch.map((user) => user.id))
          affected += result.affected
          matchedUsers.value = matchedUsers.value.slice(batch.length)
        }
        appStore.showSuccess(
          t('admin.settings.registration.emailBlacklist.disabled', { count: formatCount(affected) })
        )
        disableDialogOpen.value = false
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('common.error')))
      } finally {
        disabling.value = false
      }
    }

    onMounted(load)

    return { t, load, formatCount, checkRegisteredUsers, openEditor, closeEditor, save, addBulk, clearDraft, removeEmail, VISIBLE_LIMIT, discardDraft, closeDisableDialog, disableMatchedUsers, loading, loadError, savedEmails, checking, editorOpen, saving, dirty, draft, maxEntries, bulkInput, addResult, invalidSample, pendingAdded, pendingRemoved, search, filtered, visible, savedSet, discardConfirmOpen, disableDialogOpen, disabling, matchedUsers }
  }, props)
  const { t, load, formatCount, checkRegisteredUsers, openEditor, closeEditor, save, addBulk, clearDraft, removeEmail, VISIBLE_LIMIT, discardDraft, closeDisableDialog, disableMatchedUsers, loading, loadError, savedEmails, checking, editorOpen, saving, dirty, draft, maxEntries, bulkInput, addResult, invalidSample, pendingAdded, pendingRemoved, search, filtered, visible, savedSet, discardConfirmOpen, disableDialogOpen, disabling, matchedUsers } = $s
  return (
    <>
      <div className={cls("border-t border-[var(--surface-edge)] pt-4", props.className)} data-testid="email-blacklist-editor">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <label className="font-medium text-gray-900 dark:text-white">{t('admin.settings.registration.emailBlacklist.title')}</label>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t('admin.settings.registration.emailBlacklist.hint')}</p>
                  <p className="mt-2 text-sm" data-testid="email-blacklist-summary">
                    {loading.value ? <span className="text-gray-500 dark:text-gray-400">{t('common.loading')}</span> : loadError.value ? <span className="text-red-600 dark:text-red-400">
                        {t('admin.settings.registration.emailBlacklist.loadFailed')}
                        {" "}
                        <button className="ml-2 underline" type="button" onClick={load}>{t('admin.settings.registration.emailBlacklist.retry')}</button>
                      </span> : <span className="text-gray-700 dark:text-gray-300">
                        {t('admin.settings.registration.emailBlacklist.count', { count: formatCount(savedEmails.value.length) })}
                      </span>}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button className="btn btn-secondary btn-sm"
                    type="button"
                    disabled={loading.value || loadError.value || savedEmails.value.length === 0 || checking.value}
                    data-testid="email-blacklist-check"
                    onClick={($event: any) => checkRegisteredUsers(savedEmails.value)}>
                    <Icon className="mr-1" name="search" size="sm" />
                    {" "}
                    {t('admin.settings.registration.emailBlacklist.checkUsers')}
                  </button>
                  <button className="btn btn-primary btn-sm"
                    type="button"
                    disabled={loading.value || loadError.value || checking.value}
                    data-testid="email-blacklist-edit"
                    onClick={openEditor}>{t('admin.settings.registration.emailBlacklist.edit')}</button>
                </div>
              </div>
              <BaseDialog open={editorOpen.value}
                title={t('admin.settings.registration.emailBlacklist.editorTitle')}
                width="wide"
                closeOnEscape={false}
                onClose={closeEditor}
                footer={<Fragment><div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" type="button" disabled={saving.value} onClick={closeEditor}>{t('common.cancel')}</button>
                    <button className="btn btn-primary"
                      type="button"
                      disabled={saving.value || !dirty.value || draft.value.length > maxEntries.value}
                      data-testid="email-blacklist-save"
                      onClick={save}>{saving.value ? t('common.saving') : t('admin.settings.registration.emailBlacklist.save')}</button>
                  </div></Fragment>}>
                <div className="space-y-5">
                  <section>
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="email-blacklist-bulk">{t('admin.settings.registration.emailBlacklist.bulkLabel')}</label>
                    <textarea className="input mt-2 w-full font-mono text-sm"
                      id="email-blacklist-bulk"
                      rows="5"
                      placeholder={t('admin.settings.registration.emailBlacklist.bulkPlaceholder')}
                      data-testid="email-blacklist-bulk-input"
                      value={bulkInput.value ?? ''}
                      onChange={($event: any) => { bulkInput.value = $event.target.value }}></textarea>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <button className="btn btn-secondary btn-sm"
                        type="button"
                        disabled={!bulkInput.value.trim()}
                        data-testid="email-blacklist-bulk-add"
                        onClick={addBulk}>
                        <Icon className="mr-1" name="plus" size="sm" />
                        {" "}
                        {t('admin.settings.registration.emailBlacklist.bulkAdd')}
                      </button>
                      {addResult.value ? <span className="text-sm text-gray-600 dark:text-gray-400" data-testid="email-blacklist-add-result">
                          {t('admin.settings.registration.emailBlacklist.addResult', {
                        added: formatCount(addResult.value.added),
                        duplicates: formatCount(addResult.value.duplicates)
                      })}
                        </span> : null}
                    </div>
                    {addResult.value && addResult.value.invalid.length > 0 ? <p className="mt-2 break-all text-sm text-amber-600 dark:text-amber-400" data-testid="email-blacklist-invalid">
                        {t('admin.settings.registration.emailBlacklist.invalidResult', {
                      count: formatCount(addResult.value.invalid.length),
                      sample: invalidSample.value
                    })}
                      </p> : null}
                  </section>
                  <section>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {t('admin.settings.registration.emailBlacklist.listLabel', { count: formatCount(draft.value.length) })}
                        {" "}
                        {pendingAdded.value > 0 || pendingRemoved.value > 0 ? <span className="ml-2 font-normal text-primary-600 dark:text-primary-400" data-testid="email-blacklist-pending">
                            {t('admin.settings.registration.emailBlacklist.pending', {
                          added: formatCount(pendingAdded.value),
                          removed: formatCount(pendingRemoved.value)
                        })}
                          </span> : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <input className="input w-full text-sm sm:w-64"
                          type="search"
                          placeholder={t('admin.settings.registration.emailBlacklist.searchPlaceholder')}
                          data-testid="email-blacklist-search"
                          value={search.value ?? ''}
                          onChange={($event: any) => { search.value = $event.target.value }} />
                        <button className="btn btn-secondary btn-sm shrink-0"
                          type="button"
                          disabled={draft.value.length === 0}
                          data-testid="email-blacklist-clear"
                          onClick={clearDraft}>{t('admin.settings.registration.emailBlacklist.clear')}</button>
                      </div>
                    </div>
                    <div className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-[var(--surface-edge)]">
                      {draft.value.length === 0 ? <p className="p-4 text-sm text-gray-500 dark:text-gray-400">{t('admin.settings.registration.emailBlacklist.empty')}</p> : filtered.value.length === 0 ? <p className="p-4 text-sm text-gray-500 dark:text-gray-400">{t('admin.settings.registration.emailBlacklist.noMatch')}</p> : <ul className="divide-y divide-[var(--surface-edge)]">
                          {vFor(visible.value, (email) => (<li className="flex items-center justify-between gap-3 px-3 py-1.5" data-testid="email-blacklist-row" key={email}>
                              <span className="min-w-0 truncate font-mono text-sm text-gray-800 dark:text-gray-200" title={email}>
                                {email}
                                {" "}
                                {!savedSet.value.has(email) ? <span className="ml-2 rounded bg-primary-50 px-1.5 py-0.5 font-sans text-xs text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{t('admin.settings.registration.emailBlacklist.newTag')}</span> : null}
                              </span>
                              <button className="shrink-0 rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-dark-700 dark:hover:text-red-400"
                                type="button"
                                title={t('admin.settings.registration.emailBlacklist.remove')}
                                aria-label={t('admin.settings.registration.emailBlacklist.remove')}
                                onClick={($event: any) => removeEmail(email)}><Icon name="x" size="sm" /></button>
                            </li>))}
                        </ul>}
                    </div>
                    {filtered.value.length > VISIBLE_LIMIT ? <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                        {t('admin.settings.registration.emailBlacklist.truncated', { limit: VISIBLE_LIMIT, total: formatCount(filtered.value.length) })}
                      </p> : null}
                    {draft.value.length > maxEntries.value ? <p className="mt-2 text-sm text-red-600 dark:text-red-400" data-testid="email-blacklist-too-many">
                        {t('admin.settings.registration.emailBlacklist.tooMany', { max: formatCount(maxEntries.value) })}
                      </p> : null}
                  </section>
                </div>
              </BaseDialog>
              <ConfirmDialog open={discardConfirmOpen.value}
                title={t('admin.settings.registration.emailBlacklist.discardTitle')}
                message={t('admin.settings.registration.emailBlacklist.discardMessage', {
                added: formatCount(pendingAdded.value),
                removed: formatCount(pendingRemoved.value)
              })}
                confirmText={t('admin.settings.registration.emailBlacklist.discardConfirm')}
                cancelText={t('admin.settings.registration.emailBlacklist.discardCancel')}
                danger
                onConfirm={discardDraft}
                onClose={($event: any) => discardConfirmOpen.value = false} />
              <BaseDialog open={disableDialogOpen.value}
                title={t('admin.settings.registration.emailBlacklist.disableTitle')}
                width="normal"
                zIndex={60}
                onClose={closeDisableDialog}
                footer={<Fragment><div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" type="button" disabled={disabling.value} onClick={closeDisableDialog}>{t('admin.settings.registration.emailBlacklist.disableLater')}</button>
                    <button className="btn btn-danger"
                      type="button"
                      disabled={disabling.value}
                      data-testid="email-blacklist-disable-confirm"
                      onClick={disableMatchedUsers}>
                      {t('admin.settings.registration.emailBlacklist.disableConfirm', { count: formatCount(matchedUsers.value.length) })}
                    </button>
                  </div></Fragment>}>
                <div className="space-y-3">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {t('admin.settings.registration.emailBlacklist.disableMessage', { count: formatCount(matchedUsers.value.length) })}
                  </p>
                  <ul className="max-h-72 divide-y divide-[var(--surface-edge)] overflow-y-auto rounded-lg border border-[var(--surface-edge)]"
                    data-testid="email-blacklist-matched-users">
                    {vFor(matchedUsers.value, (user) => (<li className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm" key={user.id}>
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
