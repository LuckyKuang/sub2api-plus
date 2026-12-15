/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/UserEditModal.vue
import { useSetup, ref, reactive, computed, watch, useI18n, cls, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { useClipboard } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { AdminUser, UserAttributeValuesMap } from '@/types'
import { useStepUp, isStepUpBlocked, isStepUpCancelled, stepUpBlockReason } from '@/lib/vueStepUp'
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

export default function UserEditModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n(); const appStore = useAppStore(); const { copyToClipboard } = useClipboard()

    const submitting = ref(false); const passwordCopied = ref(false)
    const roleOptions = computed(() => [
      { value: 'user', label: t('admin.users.roles.user') },
      { value: 'admin', label: t('admin.users.roles.admin') }
    ])
    const form = reactive({
      email: '',
      password: '',
      username: '',
      notes: '',
      role: 'user' as AdminUser['role'],
      concurrency: 1,
      rpm_limit: 0,
      customAttributes: {} as UserAttributeValuesMap
    })

    watch(() => props.user, (u) => {
      if (u) {
        Object.assign(form, { email: u.email, password: '', username: u.username || '', notes: u.notes || '', role: u.role || 'user', concurrency: u.concurrency, rpm_limit: u.rpm_limit ?? 0, customAttributes: {} })
        passwordCopied.value = false
      }
    }, { immediate: true })

    const generatePassword = () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*'
      let p = ''; for (let i = 0; i < 16; i++) p += chars.charAt(Math.floor(Math.random() * chars.length))
      form.password = p
    }
    const copyPassword = async () => {
      if (form.password && await copyToClipboard(form.password, t('admin.users.passwordCopied'))) {
        passwordCopied.value = true; setTimeout(() => passwordCopied.value = false, 2000)
      }
    }
    const stepUp = useStepUp()

    const handleUpdateUser = async () => {
      if (!props.user) return
      if (!form.email.trim()) {
        appStore.showError(t('admin.users.emailRequired'))
        return
      }
      // 0 = 不限制，与网关 (AcquireUserSlot: maxConcurrency <= 0) 和批量改限额一致
      if (!Number.isInteger(form.concurrency) || form.concurrency < 0) {
        appStore.showError(t('admin.users.concurrencyNonNegative'))
        return
      }
      const userId = props.user.id
      submitting.value = true
      try {
        const data: any = { email: form.email, username: form.username, notes: form.notes, role: form.role, concurrency: form.concurrency, rpm_limit: form.rpm_limit }
        if (form.password.trim()) data.password = form.password.trim()
        // 提升为管理员属敏感操作：后端返回 STEP_UP_REQUIRED 时弹 TOTP 验证并重试
        await stepUp.run(() => adminAPI.users.update(userId, data))
        if (Object.keys(form.customAttributes).length > 0) await adminAPI.userAttributes.updateUserAttributeValues(userId, form.customAttributes)
        appStore.showSuccess(t('admin.users.userUpdated'))
        emit('success'); emit('close')
      } catch (e: any) {
        if (isStepUpCancelled(e)) {
          // 用户主动取消二次验证：静默返回，表单保持打开。
        } else if (isStepUpBlocked(e)) {
          appStore.showError(
            stepUpBlockReason(e) === 'STEP_UP_ADMIN_API_KEY_FORBIDDEN'
              ? t('stepUp.adminApiKeyForbidden')
              : t('stepUp.notEnabled')
          )
        } else {
          appStore.showError(e?.message || t('admin.users.failedToUpdate'))
        }
      } finally { submitting.value = false }
    }

    return { t, handleUpdateUser, form, copyPassword, generatePassword, stepUp, submitting, passwordCopied, roleOptions }
  }, props)
  const { t, handleUpdateUser, form, copyPassword, generatePassword, stepUp, submitting, passwordCopied, roleOptions } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.editUser')}
              width="normal"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={($event: any) => $emit('close')} type="button">{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="edit-user-form" disabled={submitting.value}>{submitting.value ? t('admin.users.updating') : t('common.update')}</button>
                </div></Fragment>}>
              {props.user ? <form className="space-y-5"
                  id="edit-user-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleUpdateUser($event) }}>
                  <div>
                    <label className="input-label">{t('admin.users.email')}</label>
                    <input className="input" type="email" value={form.email ?? ''} onChange={($event: any) => { form.email = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.users.password')}</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input className="input pr-10"
                          type="text"
                          placeholder={t('admin.users.enterNewPassword')}
                          value={form.password ?? ''}
                          onChange={($event: any) => { form.password = $event.target.value }} />
                        {form.password ? <button className={cls("absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 transition-colors surface-control", passwordCopied.value ? 'text-green-500' : 'text-gray-400')}
                            type="button"
                            onClick={copyPassword}>
                            {passwordCopied.value ? <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg> : <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5">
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
                      onChange={($event: any) => { form.username = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.users.form.roleLabel')}</label>
                    <Select options={roleOptions.value} searchable={false} value={form.role} onChange={(v: any) => { form.role = v }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.users.notes')}</label>
                    <textarea className="input" rows="3" value={form.notes ?? ''} onChange={($event: any) => { form.notes = $event.target.value }}></textarea>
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
                      onChange={($event: any) => { form.concurrency = toNumber($event.target.value) }} />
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
                      onChange={($event: any) => { form.rpm_limit = toNumber($event.target.value) }} />
                    <p className="input-hint">{t('admin.users.form.rpmLimitHint')}</p>
                  </div>
                  <UserAttributeForm userId={props.user?.id}
                    modelValue={form.customAttributes}
                    onUpdateModelValue={(v: any) => { form.customAttributes = v }} />
                </form> : null}
            </BaseDialog>
      <TotpStepUpDialog controller={stepUp} />
    </>
  )
}
