/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useQuery } from '@tanstack/react-query'
import { isWeChatWebOAuthEnabled } from '@/api/auth'
import { redeemAPI } from '@/api/redeem'
import { userQueryKey } from './hooks/useUserData'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useUserView } from '@/hooks/useUserView'
import ProfileInfoCard from '@/components/user/profile/ProfileInfoCard'
import { Icon } from '@/components/common/Icon'
import ProfilePasswordForm from '@/components/user/profile/ProfilePasswordForm'
import ProfileBalanceNotifyCard from '@/components/user/profile/ProfileBalanceNotifyCard'
import ProfileTotpCard from '@/components/user/profile/ProfileTotpCard'
import ProfilePasskeyCard from '@/components/user/profile/ProfilePasskeyCard'
import { PageHead } from '@/components/layout/PageHead'
import { useSupportReadonlyDom } from '@/lib/supportReadonlyDom'
import './profilePage.css'

export default function ProfilePage({ className }: { className?: string } = {}) {
  useSupportReadonlyDom()
  const { t } = useTranslation()
  const { user } = useUserView()
  const groupBalancesQuery = useQuery({
    queryKey: userQueryKey('group-balances'),
    queryFn: () => redeemAPI.getGroupBalances(),
  })
  const groupBalances = groupBalancesQuery.data ?? []

  const [contactInfo, setContactInfo] = useState('')
  const [balanceLowNotifyEnabled, setBalanceLowNotifyEnabled] = useState(false)
  const [systemDefaultThreshold, setSystemDefaultThreshold] = useState(0)
  const [linuxdoOAuthEnabled, setLinuxdoOAuthEnabled] = useState(false)
  const [dingtalkOAuthEnabled, setDingtalkOAuthEnabled] = useState(false)
  const [wechatOAuthEnabled, setWechatOAuthEnabled] = useState(false)
  const [wechatOAuthOpenEnabled, setWechatOAuthOpenEnabled] = useState<boolean | undefined>(undefined)
  const [wechatOAuthMPEnabled, setWechatOAuthMPEnabled] = useState<boolean | undefined>(undefined)
  const [oidcOAuthEnabled, setOidcOAuthEnabled] = useState(false)
  const [oidcOAuthProviderName, setOidcOAuthProviderName] = useState('OIDC')
  const [passkeyEnabled, setPasskeyEnabled] = useState(false)

  useEffect(() => {
    let active = true
    const context = adminSupportContext.value
    const profileRefresh = (context
      ? useAdminSupportViewStore.getState().loadTarget(context.userId)
      : useAuthStore.getState().refreshUser()
    ).catch((error) => {
      console.error('Failed to refresh profile:', error)
    })

    const settingsLoad = useAppStore.getState().fetchPublicSettings()
      .then((settings) => {
        if (!active || !settings) {
          return
        }
        setContactInfo(settings.contact_info || '')
        setBalanceLowNotifyEnabled(settings.balance_low_notify_enabled ?? false)
        setSystemDefaultThreshold(settings.balance_low_notify_threshold ?? 0)
        setLinuxdoOAuthEnabled(settings.linuxdo_oauth_enabled ?? false)
        setDingtalkOAuthEnabled(settings.dingtalk_oauth_enabled ?? false)
        setWechatOAuthEnabled(isWeChatWebOAuthEnabled(settings))
        setWechatOAuthOpenEnabled(typeof settings.wechat_oauth_open_enabled === 'boolean'
          ? settings.wechat_oauth_open_enabled
          : undefined)
        setWechatOAuthMPEnabled(typeof settings.wechat_oauth_mp_enabled === 'boolean'
          ? settings.wechat_oauth_mp_enabled
          : undefined)
        setOidcOAuthEnabled(settings.oidc_oauth_enabled ?? false)
        setOidcOAuthProviderName(settings.oidc_oauth_provider_name || 'OIDC')
        setPasskeyEnabled(settings.passkey_enabled === true)
      })
      .catch((error) => {
        console.error('Failed to load settings:', error)
      })

    void Promise.all([profileRefresh, settingsLoad])
    return () => { active = false }
  }, [])

  return (
    <>
      <div className={cls("space-y-6", className)} data-testid="profile-shell">
        <PageHead title={t('profile.title')} description={t('profile.description')} />
        <ProfileInfoCard user={user}
          groupBalances={groupBalances}
          linuxdoEnabled={linuxdoOAuthEnabled}
          dingtalkEnabled={dingtalkOAuthEnabled}
          oidcEnabled={oidcOAuthEnabled}
          oidcProviderName={oidcOAuthProviderName}
          wechatEnabled={wechatOAuthEnabled}
          wechatOpenEnabled={wechatOAuthOpenEnabled}
          wechatMpEnabled={wechatOAuthMPEnabled} />
        {contactInfo ? <div className="card workspace-shell card-enter bg-primary-50/[0.15] p-5 sm:p-6 dark:bg-primary-900/20">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-linear-to-br from-indigo-500 to-cyan-500 text-white shadow-sm"><Icon name="chat" size="lg" /></div>
            <div className="min-w-0">
              <h3 className="font-semibold text-primary-800 dark:text-primary-200">{t('common.contactSupport')}</h3>
              <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{contactInfo}</p>
            </div>
          </div>
        </div> : null}
        <ProfilePasswordForm className="workspace-shell" />
        {user && balanceLowNotifyEnabled ? <ProfileBalanceNotifyCard className="workspace-shell"
          enabled={user.balance_notify_enabled ?? true}
          threshold={user.balance_notify_threshold}
          extraEmails={user.balance_notify_extra_emails ?? []}
          systemDefaultThreshold={systemDefaultThreshold}
          userEmail={user.email} /> : null}
        <ProfileTotpCard className="workspace-shell" />
        <ProfilePasskeyCard className="workspace-shell" enabled={passkeyEnabled} />
      </div>
    </>
  )
}
