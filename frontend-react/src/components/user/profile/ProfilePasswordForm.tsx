// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/ProfilePasswordForm.vue
import { useSetup, ref, useI18n, cls, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/lib/vueSupportDirectives'
import { useAppStore } from '@/lib/vueCompatServices'
import { userAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'

interface Props {
  embedded?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfilePasswordForm(rawProps: Props) {
  const props = withDefaults(rawProps, {
  embedded: false,
})
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const appStore = useAppStore()

    const loading = ref(false)
    const form = ref({
      old_password: '',
      new_password: '',
      confirm_password: ''
    })

    const handleChangePassword = async () => {
      if (form.value.new_password !== form.value.confirm_password) {
        appStore.showError(t('profile.passwordsNotMatch'))
        return
      }

      if (form.value.new_password.length < 8) {
        appStore.showError(t('profile.passwordTooShort'))
        return
      }

      loading.value = true
      try {
        await userAPI.changePassword(form.value.old_password, form.value.new_password)
        form.value = { old_password: '', new_password: '', confirm_password: '' }
        appStore.showSuccess(t('profile.passwordChangeSuccess'))
      } catch (error: unknown) {
        appStore.showError(extractApiErrorMessage(error, t('profile.passwordChangeFailed')))
      } finally {
        loading.value = false
      }
    }

    return { t, handleChangePassword, form, loading }
  }, props)
  const { t, handleChangePassword, form, loading } = $s
  return (
    <>
      <div data-support-readonly="" className={cls(props.embedded ? 'space-y-4' : 'card', props.className)}>
              {!props.embedded ? <div className="border-b border-[var(--surface-edge)] px-6 py-4">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.changePassword')}</h2>
                </div> : null}
              <div className={cls(props.embedded ? '' : 'px-6 py-6')}>
                <form className="max-w-[460px] space-y-4"
                  onSubmit={($event: any) => { $event.preventDefault(); handleChangePassword($event) }}>
                  {props.embedded ? <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.changePassword')}</p>
                    </div> : null}
                  <div>
                    <label className="input-label" htmlFor="old_password">{t('profile.currentPassword')}</label>
                    <input className="input w-full max-w-[460px]"
                      id="old_password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={form.value.old_password ?? ''}
                      onChange={($event: any) => { form.value.old_password = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label" htmlFor="new_password">{t('profile.newPassword')}</label>
                    <input className="input w-full max-w-[460px]"
                      id="new_password"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={form.value.new_password ?? ''}
                      onChange={($event: any) => { form.value.new_password = $event.target.value }} />
                    <p className="input-hint">{t('profile.passwordHint')}</p>
                  </div>
                  <div>
                    <label className="input-label" htmlFor="confirm_password">{t('profile.confirmNewPassword')}</label>
                    <input className="input w-full max-w-[460px]"
                      id="confirm_password"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={form.value.confirm_password ?? ''}
                      onChange={($event: any) => { form.value.confirm_password = $event.target.value }} />
                  </div>
                  <div className="flex justify-start pt-4">
                    <button className="btn btn-primary" type="submit" disabled={loading.value}>{loading.value ? t('profile.changingPassword') : t('profile.changePasswordButton')}</button>
                  </div>
                </form>
              </div>
            </div>
    </>
  )
}
