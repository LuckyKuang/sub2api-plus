/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/UserCreateModal.vue
import { useSetup, ref, reactive, watch, useI18n, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/lib/vueCompatServices'
import { useStepUp, isStepUpBlocked, isStepUpCancelled, stepUpBlockReason } from '@/lib/vueStepUp'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

interface Props { show: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserCreateModal(props: Props) {
  const $s = useSetup((props: Props) => {




    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }; const { t } = useI18n()
    const appStore = useAppStore()

    const form = reactive({ email: '', password: '', username: '', notes: '', role: 'user' as 'user' | 'admin', balance: '', concurrency: 1, rpm_limit: 0 })

    const stepUp = useStepUp()
    const loading = ref(false)

    const submit = async () => {
      if (loading.value) return
      loading.value = true
      try {
        const { balance: rawBalance, ...rest } = { ...form }
        const balance = String(rawBalance).trim()
        const payload: typeof rest & { balance?: number } = { ...rest }
        if (balance !== '') {
          payload.balance = Number(balance)
        }
        // 创建管理员属敏感操作：后端返回 STEP_UP_REQUIRED 时弹 TOTP 验证并重试
        await stepUp.run(() => adminAPI.users.create(payload))
        appStore.showSuccess(t('admin.users.userCreated'))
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
          appStore.showError(e?.message || t('admin.users.failedToCreate'))
        }
      } finally { loading.value = false }
    }

    watch(() => props.show, (v) => { if(v) Object.assign(form, { email: '', password: '', username: '', notes: '', role: 'user', balance: '', concurrency: 1, rpm_limit: 0 }) })

    const generateRandomPassword = () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*'
      let p = ''; for (let i = 0; i < 16; i++) p += chars.charAt(Math.floor(Math.random() * chars.length))
      form.password = p
    }

    return { t, submit, form, generateRandomPassword, stepUp, loading }
  }, props)
  const { t, submit, form, generateRandomPassword, stepUp, loading } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.createUser')}
              width="normal"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={($event: any) => $emit('close')} type="button">{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="create-user-form" disabled={loading.value}>{loading.value ? t('admin.users.creating') : t('common.create')}</button>
                </div></Fragment>}>
              <form className="space-y-5" id="create-user-form" onSubmit={($event: any) => { $event.preventDefault(); submit($event) }}>
                <div>
                  <label className="input-label">{t('admin.users.email')}</label>
                  <input className="input"
                    type="email"
                    required
                    placeholder={t('admin.users.enterEmail')}
                    value={form.email ?? ''}
                    onChange={($event: any) => { form.email = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">{t('admin.users.password')}</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input className="input pr-10"
                        type="text"
                        required
                        placeholder={t('admin.users.enterPassword')}
                        value={form.password ?? ''}
                        onChange={($event: any) => { form.password = $event.target.value }} />
                    </div>
                    <button className="btn btn-secondary px-3" type="button" onClick={generateRandomPassword}><Icon name="refresh" size="md" /></button>
                  </div>
                </div>
                <div>
                  <label className="input-label">{t('admin.users.username')}</label>
                  <input className="input"
                    type="text"
                    placeholder={t('admin.users.enterUsername')}
                    value={form.username ?? ''}
                    onChange={($event: any) => { form.username = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">{t('admin.users.form.roleLabel')}</label>
                  <Select searchable={false}
                    options={[{ value: 'user', label: t('admin.users.roles.user') }, { value: 'admin', label: t('admin.users.roles.admin') }]}
                    value={form.role}
                    onChange={(v: any) => { form.role = v }} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="input-label">{t('admin.users.columns.balance')}</label>
                    <input className="input"
                      type="number"
                      step="any"
                      value={form.balance ?? ''}
                      onChange={($event: any) => { form.balance = toNumber($event.target.value) }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.users.columns.concurrency')}</label>
                    <input className="input"
                      type="number"
                      value={form.concurrency ?? ''}
                      onChange={($event: any) => { form.concurrency = toNumber($event.target.value) }} />
                  </div>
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
              </form>
            </BaseDialog>
      <TotpStepUpDialog controller={stepUp} />
    </>
  )
}
