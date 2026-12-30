/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { userAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'

interface Props {
  initialUsername: string
  embedded?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfileEditForm(props: Props) {
  const { t } = useTranslation()
  const embedded = props.embedded ?? false

  const [username, setUsername] = useState(props.initialUsername)
  const usernameRef = useRef(username)
  usernameRef.current = username
  const savedUsername = useRef(props.initialUsername)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const val = props.initialUsername
    if (usernameRef.current === savedUsername.current) setUsername(val)
    savedUsername.current = val
  }, [props.initialUsername])

  const handleUpdateProfile = async () => {
    if (!usernameRef.current.trim()) {
      useAppStore.getState().showError(t('profile.usernameRequired'))
      return
    }

    setLoading(true)
    const submittedUsername = usernameRef.current
    try {
      const updatedUser = await userAPI.updateProfile({
        username: submittedUsername
      })
      if (usernameRef.current === submittedUsername) setUsername(updatedUser.username)
      savedUsername.current = updatedUser.username
      if (!adminSupportContext.value) useAuthStore.setState({ user: updatedUser })
      useAppStore.getState().showSuccess(t('profile.updateSuccess'))
    } catch (error: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('profile.updateFailed')))
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <div data-support-readonly="" className={cls(embedded ? 'space-y-4' : 'card', props.className)}>
        {!embedded ? <div className="border-b border-[var(--surface-edge)] px-6 py-4">
          <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.editProfile')}</h2>
        </div> : null}
        <div className={cls(embedded ? '' : 'px-6 py-6')}>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); handleUpdateProfile() }}>
            {embedded ? <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.editProfile')}</p>
            </div> : null}
            <div>
              <label className="input-label" htmlFor="username">{t('profile.username')}</label>
              <input className="input w-full max-w-[460px]"
                id="username"
                type="text"
                placeholder={t('profile.enterUsername')}
                value={username ?? ''}
                onChange={($event: any) => setUsername($event.target.value)} />
            </div>
            <div className="flex justify-end pt-4">
              <button className="btn btn-primary" type="submit" disabled={loading}>{loading ? t('profile.updating') : t('profile.updateProfile')}</button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}
