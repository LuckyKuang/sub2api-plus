/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { passkeyAPI, type PasskeyCredentialSummary } from '@/api'
import { Icon } from '@/components/common/Icon'
import { useAppStore } from '@/stores/app'

interface Props { enabled: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfilePasskeyCard(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const supported = passkeyAPI.isSupported()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<PasskeyCredentialSummary | null>(null)
  const [deletePassword, setDeletePassword] = useState('')
  const [credentials, setCredentials] = useState<PasskeyCredentialSummary[]>([])

  // apiClient 拦截器把错误规范化为 { code, reason, message }；
  // 透出后端消息（如密码错误），否则回退到通用文案。
  function extractErrorMessage(error: unknown, fallback: string): string {
    const message = (error as { message?: string }).message
    return typeof message === 'string' && message.length > 0 ? message : fallback
  }

  async function loadCredentials(): Promise<void> {
    if (!propsRef.current.enabled) {
      setCredentials([])
      return
    }
    setLoading(true)
    try {
      setCredentials(await passkeyAPI.list())
    } catch (error) {
      // 字符串错误码在 reason 字段（code 是数字状态码）；
      // 设置变更竞态下后端仍可能返回 PASSKEY_DISABLED，静默处理
      const reason = (error as { reason?: string }).reason
      if (reason !== 'PASSKEY_DISABLED') {
        useAppStore.getState().showError(tRef.current('profile.passkey.loadFailed'))
      }
    } finally {
      setLoading(false)
    }
  }

  async function addPasskey(): Promise<void> {
    if (newPassword.length === 0) return
    setBusy(true)
    try {
      await passkeyAPI.register(newName.trim(), newPassword)
      useAppStore.getState().showSuccess(t('profile.passkey.added'))
      cancelAdd()
      await loadCredentials()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotAllowedError')) {
        useAppStore.getState().showError(extractErrorMessage(error, t('profile.passkey.addFailed')))
      }
    } finally {
      setBusy(false)
    }
  }

  function cancelAdd(): void {
    setShowAddForm(false)
    setNewName('')
    setNewPassword('')
  }

  async function renamePasskey(credential: PasskeyCredentialSummary): Promise<void> {
    const name = window.prompt(t('profile.passkey.renamePrompt'), credential.name)?.trim()
    if (!name || name === credential.name) return
    setBusy(true)
    try {
      await passkeyAPI.rename(credential.id, name)
      setCredentials(current => current.map(item => item.id === credential.id ? { ...item, name } : item))
      useAppStore.getState().showSuccess(t('profile.passkey.renamed'))
    } catch {
      useAppStore.getState().showError(t('profile.passkey.renameFailed'))
    } finally {
      setBusy(false)
    }
  }

  function deletePasskey(credential: PasskeyCredentialSummary): void {
    setDeleteTarget(credential)
    setDeletePassword('')
  }

  function closeDeleteDialog(): void {
    setDeleteTarget(null)
    setDeletePassword('')
  }

  async function confirmDelete(): Promise<void> {
    const credential = deleteTarget
    if (!credential || deletePassword.length === 0) return
    setBusy(true)
    try {
      await passkeyAPI.remove(credential.id, deletePassword)
      setCredentials(current => current.filter((item) => item.id !== credential.id))
      useAppStore.getState().showSuccess(t('profile.passkey.deleted'))
      closeDeleteDialog()
    } catch (error) {
      // 密码错误等失败保持对话框打开，允许重试
      useAppStore.getState().showError(extractErrorMessage(error, t('profile.passkey.deleteFailed')))
    } finally {
      setBusy(false)
    }
  }

  function formatDate(value: string): string {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(new Date(value))
  }

  useEffect(() => {
    void loadCredentials()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.enabled])

  return (
    <>
      <div data-support-readonly="" className={cls("card", props.className)}>
        <div className="flex flex-col gap-4 border-b border-[var(--surface-edge)] px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.passkey.title')}</h2>
            <p className="mt-1 text-sm surface-muted">{t('profile.passkey.description')}</p>
          </div>
          {props.enabled && supported && !showAddForm ? <button className="btn btn-primary w-full shrink-0 sm:w-auto"
            type="button"
            disabled={busy}
            onClick={() => setShowAddForm(true)}>{t('profile.passkey.add')}</button> : null}
        </div>
        <div className="px-6 py-6">
          {!props.enabled ? <div className="mb-5 text-sm surface-muted">{t('profile.passkey.featureDisabled')}</div> : null}
          {props.enabled && !supported ? <div className="mb-5 text-sm text-amber-600 dark:text-amber-400">{t('profile.passkey.unsupported')}</div> : null}
          <div>
            {props.enabled && supported && showAddForm ? <form className="surface-subcard mb-5 flex flex-col gap-3 p-4"
              onSubmit={event => { event.preventDefault(); addPasskey() }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="input-label" htmlFor="passkey-name">{t('profile.passkey.name')}</label>
                  <input className="input"
                    id="passkey-name"
                    maxLength={100}
                    placeholder={t('profile.passkey.namePlaceholder')}
                    autoFocus
                    value={newName ?? ''}
                    onChange={($event: any) => setNewName($event.target.value)} />
                </div>
                <div>
                  <label className="input-label" htmlFor="passkey-add-password">{t('profile.currentPassword')}</label>
                  <input className="input"
                    id="passkey-add-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder={t('profile.passkey.passwordPlaceholder')}
                    value={newPassword ?? ''}
                    onChange={($event: any) => setNewPassword($event.target.value)} />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button className="btn btn-secondary" type="button" disabled={busy} onClick={cancelAdd}>{t('common.cancel')}</button>
                <button className="btn btn-primary" type="submit" disabled={busy || newPassword.length === 0}>{busy ? t('common.processing') : t('profile.passkey.continue')}</button>
              </div>
            </form> : null}
            {loading ? <div className="flex justify-center py-6"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-500"></div></div> : credentials.length === 0 ? <div className="surface-subcard border-dashed px-4 py-8 text-center text-sm surface-muted">{t('profile.passkey.empty')}</div> : <div className="divide-y divide-[var(--surface-edge)]">
              {credentials.map((credential) => (<div className="flex flex-col gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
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
                    disabled={busy}
                    onClick={() => renamePasskey(credential)}>{t('common.edit')}</button>
                  <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50/25 dark:text-red-300 dark:hover:bg-red-950/30"
                    type="button"
                    disabled={busy}
                    onClick={() => deletePasskey(credential)}>{t('common.delete')}</button>
                </div>
              </div>))}
            </div>}
          </div>
        </div>
        {deleteTarget ? <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="fixed inset-0 transition-opacity surface-overlay" onClick={closeDeleteDialog}></div>
            <div className="relative w-full max-w-md transform border border-[var(--surface-edge)] p-6 shadow-xl transition-all surface-panel">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('profile.passkey.deleteTitle')}</h3>
              <p className="mt-2 break-words text-sm surface-muted">{t('profile.passkey.deleteConfirm', { name: deleteTarget.name })}</p>
              <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); confirmDelete() }}>
                <div>
                  <label className="input-label" htmlFor="passkey-delete-password">{t('profile.currentPassword')}</label>
                  <input className="input"
                    id="passkey-delete-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder={t('profile.passkey.passwordPlaceholder')}
                    autoFocus
                    value={deletePassword ?? ''}
                    onChange={($event: any) => setDeletePassword($event.target.value)} />
                </div>
                <div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" disabled={busy} onClick={closeDeleteDialog}>{t('common.cancel')}</button>
                  <button className="btn btn-danger" type="submit" disabled={busy || deletePassword.length === 0}>{busy ? t('common.processing') : t('common.delete')}</button>
                </div>
              </form>
            </div>
          </div>
        </div> : null}
      </div>
    </>
  )
}
