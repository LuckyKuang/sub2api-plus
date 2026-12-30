import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { userAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'

interface Props {
  embedded?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfilePasswordForm(rawProps: Props) {
  const embedded = rawProps.embedded ?? false
  const { t } = useTranslation()

  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    old_password: '',
    new_password: '',
    confirm_password: ''
  })

  const handleChangePassword = async () => {
    if (form.new_password !== form.confirm_password) {
      useAppStore.getState().showError(t('profile.passwordsNotMatch'))
      return
    }

    if (form.new_password.length < 8) {
      useAppStore.getState().showError(t('profile.passwordTooShort'))
      return
    }

    setLoading(true)
    try {
      await userAPI.changePassword(form.old_password, form.new_password)
      setForm({ old_password: '', new_password: '', confirm_password: '' })
      useAppStore.getState().showSuccess(t('profile.passwordChangeSuccess'))
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('profile.passwordChangeFailed')))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div data-support-readonly="" className={cls(embedded ? 'space-y-4' : 'card', rawProps.className)}>
      {!embedded ? <div className="border-b border-[var(--surface-edge)] px-6 py-4">
        <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.changePassword')}</h2>
      </div> : null}
      <div className={cls(embedded ? '' : 'px-6 py-6')}>
        <form className="max-w-[460px] space-y-4"
          onSubmit={event => { event.preventDefault(); handleChangePassword() }}>
          {embedded ? <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.changePassword')}</p>
          </div> : null}
          <div>
            <label className="input-label" htmlFor="old_password">{t('profile.currentPassword')}</label>
            <input className="input w-full max-w-[460px]"
              id="old_password"
              type="password"
              required
              autoComplete="current-password"
              value={form.old_password ?? ''}
              onChange={($event: any) => { setForm(f => ({ ...f, old_password: $event.target.value })) }} />
          </div>
          <div>
            <label className="input-label" htmlFor="new_password">{t('profile.newPassword')}</label>
            <input className="input w-full max-w-[460px]"
              id="new_password"
              type="password"
              required
              autoComplete="new-password"
              value={form.new_password ?? ''}
              onChange={($event: any) => { setForm(f => ({ ...f, new_password: $event.target.value })) }} />
            <p className="input-hint">{t('profile.passwordHint')}</p>
          </div>
          <div>
            <label className="input-label" htmlFor="confirm_password">{t('profile.confirmNewPassword')}</label>
            <input className="input w-full max-w-[460px]"
              id="confirm_password"
              type="password"
              required
              autoComplete="new-password"
              value={form.confirm_password ?? ''}
              onChange={($event: any) => { setForm(f => ({ ...f, confirm_password: $event.target.value })) }} />
          </div>
          <div className="flex justify-start pt-4">
            <button className="btn btn-primary" type="submit" disabled={loading}>{loading ? t('profile.changingPassword') : t('profile.changePasswordButton')}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
