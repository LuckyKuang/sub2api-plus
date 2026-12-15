// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/ProfileEditForm.vue
import { useSetup, ref, watch, useI18n, cls, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/lib/vueSupportDirectives'
import { useUserView as useAuthStore } from '@/lib/vueCompatServices'
import { useAppStore } from '@/lib/vueCompatServices'
import { userAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'

interface Props {
  initialUsername: string
  embedded?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfileEditForm(rawProps: Props) {
  const props = withDefaults(rawProps, {
  embedded: false,
})
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const authStore = useAuthStore()
    const appStore = useAppStore()

    const username = ref(props.initialUsername)
    let savedUsername = props.initialUsername
    const loading = ref(false)

    watch(() => props.initialUsername, (val) => {
      if (username.value === savedUsername) username.value = val
      savedUsername = val
    })

    const handleUpdateProfile = async () => {
      if (!username.value.trim()) {
        appStore.showError(t('profile.usernameRequired'))
        return
      }

      loading.value = true
      const submittedUsername = username.value
      try {
        const updatedUser = await userAPI.updateProfile({
          username: submittedUsername
        })
        if (username.value === submittedUsername) username.value = updatedUser.username
        savedUsername = updatedUser.username
        authStore.user = updatedUser
        appStore.showSuccess(t('profile.updateSuccess'))
      } catch (error: unknown) {
        appStore.showError(extractApiErrorMessage(error, t('profile.updateFailed')))
      } finally {
        loading.value = false
      }
    }

    return { t, handleUpdateProfile, username, loading }
  }, props)
  const { t, handleUpdateProfile, username, loading } = $s
  return (
    <>
      <div data-support-readonly="" className={cls(props.embedded ? 'space-y-4' : 'card', props.className)}>
              {!props.embedded ? <div className="border-b border-[var(--surface-edge)] px-6 py-4">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.editProfile')}</h2>
                </div> : null}
              <div className={cls(props.embedded ? '' : 'px-6 py-6')}>
                <form className="space-y-4" onSubmit={($event: any) => { $event.preventDefault(); handleUpdateProfile($event) }}>
                  {props.embedded ? <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.editProfile')}</p>
                    </div> : null}
                  <div>
                    <label className="input-label" htmlFor="username">{t('profile.username')}</label>
                    <input className="input w-full max-w-[460px]"
                      id="username"
                      type="text"
                      placeholder={t('profile.enterUsername')}
                      value={username.value ?? ''}
                      onChange={($event: any) => { username.value = $event.target.value }} />
                  </div>
                  <div className="flex justify-end pt-4">
                    <button className="btn btn-primary" type="submit" disabled={loading.value}>{loading.value ? t('profile.updating') : t('profile.updateProfile')}</button>
                  </div>
                </form>
              </div>
            </div>
    </>
  )
}
