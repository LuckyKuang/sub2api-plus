/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { useClipboard } from '@/hooks/useClipboard'
import { adminAPI } from '@/api/admin'
import type { AdminUser, UserAttributeValuesMap } from '@/types'
import { useStepUp, isStepUpBlocked, isStepUpCancelled, stepUpBlockReason } from '@/lib/stepUp'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import UserAttributeForm from '@/components/user/UserAttributeForm'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

interface Props { show: boolean, user: AdminUser | null
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface EditForm {
  email: string
  password: string
  username: string
  notes: string
  role: AdminUser['role']
  concurrency: number
  rpm_limit: number
  customAttributes: UserAttributeValuesMap
}

const emptyForm = (): EditForm => ({ email: '', password: '', username: '', notes: '', role: 'user', concurrency: 1, rpm_limit: 0, customAttributes: {} })

export default function UserEditModal(props: Props) {
  const { t } = useTranslation()
  const { copyToClipboard } = useClipboard()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [submitting, setSubmitting] = useState(false)
  const [passwordCopied, setPasswordCopied] = useState(false)
  const [form, setForm] = useState<EditForm>(emptyForm)
  const freshStepUp = useStepUp()
  const stepUpRef = useRef(freshStepUp)
  const stepUp = stepUpRef.current

  const roleOptions = [
    { value: 'user', label: t('admin.users.roles.user') },
    { value: 'admin', label: t('admin.users.roles.admin') }
  ]

  useEffect(() => {
    const u = props.user
    if (u) {
      setForm({ email: u.email, password: '', username: u.username || '', notes: u.notes || '', role: u.role || 'user', concurrency: u.concurrency, rpm_limit: u.rpm_limit ?? 0, customAttributes: {} })
      setPasswordCopied(false)
    }
  }, [props.user])

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*'
    let p = ''; for (let i = 0; i < 16; i++) p += chars.charAt(Math.floor(Math.random() * chars.length))
    setForm(prev => ({ ...prev, password: p }))
  }
  const copyPassword = async () => {
    if (form.password && await copyToClipboard(form.password, t('admin.users.passwordCopied'))) {
      setPasswordCopied(true); setTimeout(() => setPasswordCopied(false), 2000)
    }
  }

  const handleUpdateUser = async () => {
    if (!props.user) return
    if (!form.email.trim()) {
      useAppStore.getState().showError(t('admin.users.emailRequired'))
      return
    }
    // 0 = 不限制，与网关 (AcquireUserSlot: maxConcurrency <= 0) 和批量改限额一致
    if (!Number.isInteger(form.concurrency) || form.concurrency < 0) {
      useAppStore.getState().showError(t('admin.users.concurrencyNonNegative'))
      return
    }
    const userId = props.user.id
    setSubmitting(true)
    try {
      const data: any = { email: form.email, username: form.username, notes: form.notes, role: form.role, concurrency: form.concurrency, rpm_limit: form.rpm_limit }
      if (form.password.trim()) data.password = form.password.trim()
      // 提升为管理员属敏感操作：后端返回 STEP_UP_REQUIRED 时弹 TOTP 验证并重试
      await stepUp.run(() => adminAPI.users.update(userId, data))
      if (Object.keys(form.customAttributes).length > 0) await adminAPI.userAttributes.updateUserAttributeValues(userId, form.customAttributes)
      useAppStore.getState().showSuccess(t('admin.users.userUpdated'))
      emit('success'); emit('close')
    } catch (e: any) {
      if (isStepUpCancelled(e)) {
        // 用户主动取消二次验证：静默返回，表单保持打开。
      } else if (isStepUpBlocked(e)) {
        useAppStore.getState().showError(
          stepUpBlockReason(e) === 'STEP_UP_ADMIN_API_KEY_FORBIDDEN'
            ? t('stepUp.adminApiKeyForbidden')
            : t('stepUp.notEnabled')
        )
      } else {
        useAppStore.getState().showError(e?.message || t('admin.users.failedToUpdate'))
      }
    } finally { setSubmitting(false) }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.users.editUser')}
        width="normal"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" onClick={() => emit('close')} type="button">{t('common.cancel')}</button>
          <button className="btn btn-primary" type="submit" form="edit-user-form" disabled={submitting}>{submitting ? t('admin.users.updating') : t('common.update')}</button>
        </div></Fragment>}>
        {props.user ? <form className="modal-section"
          id="edit-user-form"
          onSubmit={($event: any) => { $event.preventDefault(); handleUpdateUser() }}>
          <div>
            <label className="input-label">{t('admin.users.email')}</label>
            <input className="input" type="email" value={form.email ?? ''} onChange={($event: any) => { const email = $event.target.value; setForm(prev => ({ ...prev, email })) }} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.password')}</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input className="input pr-10"
                  type="text"
                  placeholder={t('admin.users.enterNewPassword')}
                  value={form.password ?? ''}
                  onChange={($event: any) => { const password = $event.target.value; setForm(prev => ({ ...prev, password })) }} />
                {form.password ? <button className={cls("absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 transition-colors surface-control", passwordCopied ? 'text-green-500' : 'text-gray-400')}
                  type="button"
                  onClick={copyPassword}>
                  {passwordCopied ? <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg> : <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
                    <path strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184"></path>
                  </svg>}
                </button> : null}
              </div>
              <button className="btn btn-secondary px-3" type="button" onClick={generatePassword}><Icon name="refresh" size="md" /></button>
            </div>
          </div>
          <div>
            <label className="input-label">{t('admin.users.username')}</label>
            <input className="input"
              type="text"
              value={form.username ?? ''}
              onChange={($event: any) => { const username = $event.target.value; setForm(prev => ({ ...prev, username })) }} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.form.roleLabel')}</label>
            <Select options={roleOptions} searchable={false} value={form.role} onChange={(v: any) => setForm(prev => ({ ...prev, role: v }))} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.notes')}</label>
            <textarea className="input" rows={3} value={form.notes ?? ''} onChange={($event: any) => { const notes = $event.target.value; setForm(prev => ({ ...prev, notes })) }}></textarea>
          </div>
          <div>
            <label className="input-label">{t('admin.users.columns.concurrency')}</label>
            <input className="input"
              type="number"
              min="0"
              step="1"
              placeholder={t('admin.users.form.concurrencyPlaceholder')}
              data-test="concurrency-input"
              value={form.concurrency ?? ''}
              onChange={($event: any) => { const concurrency = Number($event.target.value); setForm(prev => ({ ...prev, concurrency })) }} />
            <p className="input-hint">{t('admin.users.form.concurrencyHint')}</p>
          </div>
          <div>
            <label className="input-label">{t('admin.users.form.rpmLimit')}</label>
            <input className="input"
              type="number"
              min="0"
              step="1"
              placeholder={t('admin.users.form.rpmLimitPlaceholder')}
              value={form.rpm_limit ?? ''}
              onChange={($event: any) => { const rpm_limit = Number($event.target.value); setForm(prev => ({ ...prev, rpm_limit })) }} />
            <p className="input-hint">{t('admin.users.form.rpmLimitHint')}</p>
          </div>
          <UserAttributeForm userId={props.user?.id}
            modelValue={form.customAttributes}
            onUpdateModelValue={(v: any) => setForm(prev => ({ ...prev, customAttributes: v }))} />
        </form> : null}
      </BaseDialog>
      <TotpStepUpDialog controller={stepUp} />
    </>
  )
}
