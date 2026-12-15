// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/ProfileTotpCard.vue
import { useSetup, ref, onMounted, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/lib/vueSupportDirectives'
import { totpAPI } from '@/api'
import type { TotpStatus } from '@/types'
import TotpSetupModal from './TotpSetupModal'
import TotpDisableDialog from './TotpDisableDialog'

export default function ProfileTotpCard(props: any) {
  const $s = useSetup((props: any) => {


    const { t } = useI18n()

    const loading = ref(true)
    const status = ref<TotpStatus | null>(null)
    const showSetupModal = ref(false)
    const showDisableDialog = ref(false)

    const loadStatus = async () => {
      loading.value = true
      try {
        status.value = await totpAPI.getStatus()
      } catch (error) {
        console.error('Failed to load TOTP status:', error)
      } finally {
        loading.value = false
      }
    }

    const handleSetupSuccess = () => {
      showSetupModal.value = false
      loadStatus()
    }

    const handleDisableSuccess = () => {
      showDisableDialog.value = false
      loadStatus()
    }

    const formatDate = (timestamp: number) => {
      // Backend returns Unix timestamp in seconds, convert to milliseconds
      const date = new Date(timestamp * 1000)
      return date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    }

    onMounted(() => {
      loadStatus()
    })

    return { t, formatDate, handleSetupSuccess, handleDisableSuccess, loading, status, showDisableDialog, showSetupModal }
  }, props)
  const { t, formatDate, handleSetupSuccess, handleDisableSuccess, loading, status, showDisableDialog, showSetupModal } = $s
  return (
    <>
      <div data-support-readonly="" className={cls("card", props.className)}>
              <div className="border-b border-[var(--surface-edge)] px-6 py-4">
                <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.totp.title')}</h2>
                <p className="mt-1 text-sm surface-muted">{t('profile.totp.description')}</p>
              </div>
              <div className="px-6 py-6">
                {loading.value ? <div className="flex items-center justify-center py-8"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div></div> : status.value && !status.value.feature_enabled ? <div className="flex items-center gap-4 py-4">
                    <div className="flex-shrink-0 rounded-full surface-inset p-3">
                      <svg className="h-6 w-6 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                        <path strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"></path>
                      </svg>
                    </div>
                    <div>
                      <p className="font-medium surface-muted">{t('profile.totp.featureDisabled')}</p>
                      <p className="text-sm surface-muted">{t('profile.totp.featureDisabledHint')}</p>
                    </div>
                  </div> : status.value?.enabled ? <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="flex-shrink-0 rounded-full bg-green-100/[0.15] p-3 dark:bg-green-900/30">
                        <svg className="h-6 w-6 text-green-600 dark:text-green-400"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth="1.5">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"></path>
                        </svg>
                      </div>
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">{t('profile.totp.enabled')}</p>
                        {status.value.enabled_at ? <p className="text-sm surface-muted">{t('profile.totp.enabledAt')}{": "}{formatDate(status.value.enabled_at)}</p> : null}
                      </div>
                    </div>
                    <button className="btn btn-outline-danger w-full sm:w-auto sm:shrink-0"
                      type="button"
                      onClick={($event: any) => showDisableDialog.value = true}>{t('profile.totp.disable')}</button>
                  </div> : <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="flex-shrink-0 rounded-full surface-inset p-3">
                        <svg className="h-6 w-6 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"></path>
                        </svg>
                      </div>
                      <div>
                        <p className="font-medium surface-muted">{t('profile.totp.notEnabled')}</p>
                        <p className="text-sm surface-muted">{t('profile.totp.notEnabledHint')}</p>
                      </div>
                    </div>
                    <button className="btn btn-primary w-full sm:w-auto sm:shrink-0"
                      type="button"
                      onClick={($event: any) => showSetupModal.value = true}>{t('profile.totp.enable')}</button>
                  </div>}
              </div>
              {showSetupModal.value ? <TotpSetupModal onClose={($event: any) => showSetupModal.value = false} onSuccess={handleSetupSuccess} /> : null}
              {showDisableDialog.value ? <TotpDisableDialog onClose={($event: any) => showDisableDialog.value = false} onSuccess={handleDisableSuccess} /> : null}
            </div>
    </>
  )
}
