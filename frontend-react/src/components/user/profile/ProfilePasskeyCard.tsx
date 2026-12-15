// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/ProfilePasskeyCard.vue
import { useSetup, ref, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/lib/vueSupportDirectives'
import { passkeyAPI, type PasskeyCredentialSummary } from '@/api'
import { Icon } from '@/components/common/Icon'
import { useAppStore } from '@/lib/vueCompatServices'

interface Props { enabled: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfilePasskeyCard(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const appStore = useAppStore()
    const supported = passkeyAPI.isSupported()
    const loading = ref(false)
    const busy = ref(false)
    const showAddForm = ref(false)
    const newName = ref('')
    const newPassword = ref('')
    const deleteTarget = ref<PasskeyCredentialSummary | null>(null)
    const deletePassword = ref('')
    const credentials = ref<PasskeyCredentialSummary[]>([])

    // apiClient 拦截器把错误规范化为 { code, reason, message }；
    // 透出后端消息（如密码错误），否则回退到通用文案。
    function extractErrorMessage(error: unknown, fallback: string): string {
      const message = (error as { message?: string }).message
      return typeof message === 'string' && message.length > 0 ? message : fallback
    }

    async function loadCredentials(): Promise<void> {
      if (!props.enabled) {
        credentials.value = []
        return
      }
      loading.value = true
      try {
        credentials.value = await passkeyAPI.list()
      } catch (error) {
        // 字符串错误码在 reason 字段（code 是数字状态码）；
        // 设置变更竞态下后端仍可能返回 PASSKEY_DISABLED，静默处理
        const reason = (error as { reason?: string }).reason
        if (reason !== 'PASSKEY_DISABLED') {
          appStore.showError(t('profile.passkey.loadFailed'))
        }
      } finally {
        loading.value = false
      }
    }

    async function addPasskey(): Promise<void> {
      if (newPassword.value.length === 0) return
      busy.value = true
      try {
        await passkeyAPI.register(newName.value.trim(), newPassword.value)
        appStore.showSuccess(t('profile.passkey.added'))
        cancelAdd()
        await loadCredentials()
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotAllowedError')) {
          appStore.showError(extractErrorMessage(error, t('profile.passkey.addFailed')))
        }
      } finally {
        busy.value = false
      }
    }

    function cancelAdd(): void {
      showAddForm.value = false
      newName.value = ''
      newPassword.value = ''
    }

    async function renamePasskey(credential: PasskeyCredentialSummary): Promise<void> {
      const name = window.prompt(t('profile.passkey.renamePrompt'), credential.name)?.trim()
      if (!name || name === credential.name) return
      busy.value = true
      try {
        await passkeyAPI.rename(credential.id, name)
        credential.name = name
        appStore.showSuccess(t('profile.passkey.renamed'))
      } catch {
        appStore.showError(t('profile.passkey.renameFailed'))
      } finally {
        busy.value = false
      }
    }

    function deletePasskey(credential: PasskeyCredentialSummary): void {
      deleteTarget.value = credential
      deletePassword.value = ''
    }

    function closeDeleteDialog(): void {
      deleteTarget.value = null
      deletePassword.value = ''
    }

    async function confirmDelete(): Promise<void> {
      const credential = deleteTarget.value
      if (!credential || deletePassword.value.length === 0) return
      busy.value = true
      try {
        await passkeyAPI.remove(credential.id, deletePassword.value)
        credentials.value = credentials.value.filter((item) => item.id !== credential.id)
        appStore.showSuccess(t('profile.passkey.deleted'))
        closeDeleteDialog()
      } catch (error) {
        // 密码错误等失败保持对话框打开，允许重试
        appStore.showError(extractErrorMessage(error, t('profile.passkey.deleteFailed')))
      } finally {
        busy.value = false
      }
    }

    function formatDate(value: string): string {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      }).format(new Date(value))
    }

    watch(
      () => props.enabled,
      () => {
        void loadCredentials()
      },
      { immediate: true }
    )

    return { t, supported, addPasskey, cancelAdd, formatDate, renamePasskey, deletePasskey, closeDeleteDialog, confirmDelete, busy, showAddForm, newName, newPassword, loading, credentials, deleteTarget, deletePassword }
  }, props)
  const { t, supported, addPasskey, cancelAdd, formatDate, renamePasskey, deletePasskey, closeDeleteDialog, confirmDelete, busy, showAddForm, newName, newPassword, loading, credentials, deleteTarget, deletePassword } = $s
  return (
    <>
      <div data-support-readonly="" className={cls("card", props.className)}>
              <div className="flex flex-col gap-4 border-b border-[var(--surface-edge)] px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.passkey.title')}</h2>
                  <p className="mt-1 text-sm surface-muted">{t('profile.passkey.description')}</p>
                </div>
                {props.enabled && supported && !showAddForm.value ? <button className="btn btn-primary w-full shrink-0 sm:w-auto"
                    type="button"
                    disabled={busy.value}
                    onClick={($event: any) => showAddForm.value = true}>{t('profile.passkey.add')}</button> : null}
              </div>
              <div className="px-6 py-6">
                {!props.enabled ? <div className="mb-5 text-sm surface-muted">{t('profile.passkey.featureDisabled')}</div> : null}
                {props.enabled && !supported ? <div className="mb-5 text-sm text-amber-600 dark:text-amber-400">{t('profile.passkey.unsupported')}</div> : null}
                <div>
                  {props.enabled && supported && showAddForm.value ? <form className="surface-subcard mb-5 flex flex-col gap-3 p-4"
                      onSubmit={($event: any) => { $event.preventDefault(); addPasskey($event) }}>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="input-label" htmlFor="passkey-name">{t('profile.passkey.name')}</label>
                          <input className="input"
                            id="passkey-name"
                            maxLength="100"
                            placeholder={t('profile.passkey.namePlaceholder')}
                            autoFocus
                            value={newName.value ?? ''}
                            onChange={($event: any) => { newName.value = $event.target.value }} />
                        </div>
                        <div>
                          <label className="input-label" htmlFor="passkey-add-password">{t('profile.currentPassword')}</label>
                          <input className="input"
                            id="passkey-add-password"
                            type="password"
                            autoComplete="current-password"
                            placeholder={t('profile.passkey.passwordPlaceholder')}
                            value={newPassword.value ?? ''}
                            onChange={($event: any) => { newPassword.value = $event.target.value }} />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button className="btn btn-secondary" type="button" disabled={busy.value} onClick={cancelAdd}>{t('common.cancel')}</button>
                        <button className="btn btn-primary" type="submit" disabled={busy.value || newPassword.value.length === 0}>{busy.value ? t('common.processing') : t('profile.passkey.continue')}</button>
                      </div>
                    </form> : null}
                  {loading.value ? <div className="flex justify-center py-6"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-500"></div></div> : credentials.value.length === 0 ? <div className="surface-subcard border-dashed px-4 py-8 text-center text-sm surface-muted">{t('profile.passkey.empty')}</div> : <div className="divide-y divide-[var(--surface-edge)]">
                      {vFor(credentials.value, (credential) => (<div className="flex flex-col gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                          key={credential.id}>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <Icon className="shrink-0 text-primary-500" name="key" size="md" />
                              <p className="min-w-0 flex-1 truncate font-medium text-gray-900 dark:text-white">{credential.name}</p>
                              {credential.backup ? <span className="shrink-0 whitespace-nowrap rounded-md bg-green-50/[0.15] px-2 py-0.5 text-xs text-green-700 dark:bg-green-900/30 dark:text-green-300">{t('profile.passkey.synced')}</span> : null}
                            </div>
                            <p className="mt-1 text-xs surface-muted">
                              {t('profile.passkey.createdAt', { date: formatDate(credential.created_at) })}
                              {" "}
                              {credential.last_used_at ? <Fragment>{" · "}{t('profile.passkey.lastUsed', { date: formatDate(credential.last_used_at) })}</Fragment> : null}
                            </p>
                          </div>
                          <div className="flex shrink-0 justify-end gap-2">
                            <button className="btn btn-secondary btn-sm"
                              type="button"
                              disabled={busy.value}
                              onClick={($event: any) => renamePasskey(credential)}>{t('common.edit')}</button>
                            <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50/25 dark:text-red-300 dark:hover:bg-red-950/30"
                              type="button"
                              disabled={busy.value}
                              onClick={($event: any) => deletePasskey(credential)}>{t('common.delete')}</button>
                          </div>
                        </div>))}
                    </div>}
                </div>
              </div>
              {deleteTarget.value ? <div className="fixed inset-0 z-50 overflow-y-auto">
                  <div className="flex min-h-full items-center justify-center p-4">
                    <div className="fixed inset-0 transition-opacity surface-overlay" onClick={closeDeleteDialog}></div>
                    <div className="relative w-full max-w-md transform border border-[var(--surface-edge)] p-6 shadow-xl transition-all surface-panel">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('profile.passkey.deleteTitle')}</h3>
                      <p className="mt-2 break-words text-sm surface-muted">{t('profile.passkey.deleteConfirm', { name: deleteTarget.value.name })}</p>
                      <form className="mt-4 space-y-4" onSubmit={($event: any) => { $event.preventDefault(); confirmDelete($event) }}>
                        <div>
                          <label className="input-label" htmlFor="passkey-delete-password">{t('profile.currentPassword')}</label>
                          <input className="input"
                            id="passkey-delete-password"
                            type="password"
                            autoComplete="current-password"
                            placeholder={t('profile.passkey.passwordPlaceholder')}
                            autoFocus
                            value={deletePassword.value ?? ''}
                            onChange={($event: any) => { deletePassword.value = $event.target.value }} />
                        </div>
                        <div className="flex justify-end gap-3">
                          <button className="btn btn-secondary" type="button" disabled={busy.value} onClick={closeDeleteDialog}>{t('common.cancel')}</button>
                          <button className="btn btn-danger" type="submit" disabled={busy.value || deletePassword.value.length === 0}>{busy.value ? t('common.processing') : t('common.delete')}</button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div> : null}
            </div>
    </>
  )
}
