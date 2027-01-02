/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/stores/app'
import { useStepUp, isStepUpBlocked, isStepUpCancelled, stepUpBlockReason } from '@/lib/stepUp'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

interface Props { show: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface CreateForm {
  email: string
  password: string
  username: string
  notes: string
  role: 'user' | 'admin'
  balance: string | number
  concurrency: number
  rpm_limit: number
}

const emptyForm = (): CreateForm => ({ email: '', password: '', username: '', notes: '', role: 'user', balance: '', concurrency: 1, rpm_limit: 0 })

export default function UserCreateModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [form, setForm] = useState<CreateForm>(emptyForm)
  const [loading, setLoading] = useState(false)
  const freshStepUp = useStepUp()
  const stepUpRef = useRef(freshStepUp)
  const stepUp = stepUpRef.current

  useEffect(() => {
    if (props.show) setForm(emptyForm())
  }, [props.show])

  const submit = async () => {
    if (loading) return
    setLoading(true)
    try {
      const { balance: rawBalance, ...rest } = form
      const balance = String(rawBalance).trim()
      const payload: typeof rest & { balance?: number } = { ...rest }
      if (balance !== '') {
        payload.balance = Number(balance)
      }
      // 创建管理员属敏感操作：后端返回 STEP_UP_REQUIRED 时弹 TOTP 验证并重试
      await stepUp.run(() => adminAPI.users.create(payload))
      useAppStore.getState().showSuccess(t('admin.users.userCreated'))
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
        useAppStore.getState().showError(e?.message || t('admin.users.failedToCreate'))
      }
    } finally { setLoading(false) }
  }

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*'
    let p = ''; for (let i = 0; i < 16; i++) p += chars.charAt(Math.floor(Math.random() * chars.length))
    setForm(prev => ({ ...prev, password: p }))
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.users.createUser')}
        width="normal"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" onClick={() => emit('close')} type="button">{t('common.cancel')}</button>
          <button className="btn btn-primary" type="submit" form="create-user-form" disabled={loading}>{loading ? t('admin.users.creating') : t('common.create')}</button>
        </div></Fragment>}>
        <form className="modal-section" id="create-user-form" onSubmit={($event: any) => { $event.preventDefault(); submit() }}>
          <div>
            <label className="input-label">{t('admin.users.email')}</label>
            <input className="input"
              type="email"
              required
              placeholder={t('admin.users.enterEmail')}
              value={form.email ?? ''}
              onChange={($event: any) => { const email = $event.target.value; setForm(prev => ({ ...prev, email })) }} />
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
                  onChange={($event: any) => { const password = $event.target.value; setForm(prev => ({ ...prev, password })) }} />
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
              onChange={($event: any) => { const username = $event.target.value; setForm(prev => ({ ...prev, username })) }} />
          </div>
          <div>
            <label className="input-label">{t('admin.users.form.roleLabel')}</label>
            <Select searchable={false}
              options={[{ value: 'user', label: t('admin.users.roles.user') }, { value: 'admin', label: t('admin.users.roles.admin') }]}
              value={form.role}
              onChange={(v: any) => setForm(prev => ({ ...prev, role: v }))} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="input-label">{t('admin.users.columns.balance')}</label>
              <input className="input"
                type="number"
                step="any"
                value={form.balance ?? ''}
                onChange={($event: any) => { const balance = Number($event.target.value); setForm(prev => ({ ...prev, balance })) }} />
            </div>
            <div>
              <label className="input-label">{t('admin.users.columns.concurrency')}</label>
              <input className="input"
                type="number"
                value={form.concurrency ?? ''}
                onChange={($event: any) => { const concurrency = Number($event.target.value); setForm(prev => ({ ...prev, concurrency })) }} />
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
              onChange={($event: any) => { const rpm_limit = Number($event.target.value); setForm(prev => ({ ...prev, rpm_limit })) }} />
            <p className="input-hint">{t('admin.users.form.rpmLimitHint')}</p>
          </div>
        </form>
      </BaseDialog>
      <TotpStepUpDialog controller={stepUp} />
    </>
  )
}
