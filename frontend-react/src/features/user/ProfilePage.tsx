/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/user/ProfileView.vue
import { useSetup, ref, computed, onMounted, useI18n, cls } from '@/lib/vueCompat'
import { useQuery } from '@tanstack/react-query'
import { isWeChatWebOAuthEnabled } from '@/api/auth'
import { redeemAPI } from '@/api/redeem'
import { userQueryKey } from './hooks/useUserData'
import { useAppStore } from '@/lib/vueCompatServices'
import { useUserView as useAuthStore } from '@/lib/vueCompatServices'
import ProfileInfoCard from '@/components/user/profile/ProfileInfoCard'
import { Icon } from '@/components/common/Icon'
import ProfilePasswordForm from '@/components/user/profile/ProfilePasswordForm'
import ProfileBalanceNotifyCard from '@/components/user/profile/ProfileBalanceNotifyCard'
import ProfileTotpCard from '@/components/user/profile/ProfileTotpCard'
import ProfilePasskeyCard from '@/components/user/profile/ProfilePasskeyCard'
import { useSupportReadonlyDom } from '@/lib/vueSupportReadonlyDom'
import './profilePage.css'

export default function ProfilePage({ className }: { className?: string } = {}) {
  useSupportReadonlyDom()
  const groupBalancesQuery = useQuery({
    queryKey: userQueryKey('group-balances'),
    queryFn: () => redeemAPI.getGroupBalances(),
  })
  const groupBalances = groupBalancesQuery.data ?? []
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()
    const appStore = useAppStore()
    const authStore = useAuthStore()
    const user = computed(() => authStore.user)

    const contactInfo = ref('')
    const balanceLowNotifyEnabled = ref(false)
    const systemDefaultThreshold = ref(0)
    const linuxdoOAuthEnabled = ref(false)
    const dingtalkOAuthEnabled = ref(false)
    const wechatOAuthEnabled = ref(false)
    const wechatOAuthOpenEnabled = ref<boolean | undefined>(undefined)
    const wechatOAuthMPEnabled = ref<boolean | undefined>(undefined)
    const oidcOAuthEnabled = ref(false)
    const oidcOAuthProviderName = ref('OIDC')
    const passkeyEnabled = ref(false)

    onMounted(async () => {
      const profileRefresh = authStore.refreshUser().catch((error) => {
        console.error('Failed to refresh profile:', error)
      })

      const settingsLoad = appStore.fetchPublicSettings()
        .then((settings) => {
          if (!settings) {
            return
          }
          contactInfo.value = settings.contact_info || ''
          balanceLowNotifyEnabled.value = settings.balance_low_notify_enabled ?? false
          systemDefaultThreshold.value = settings.balance_low_notify_threshold ?? 0
          linuxdoOAuthEnabled.value = settings.linuxdo_oauth_enabled ?? false
          dingtalkOAuthEnabled.value = settings.dingtalk_oauth_enabled ?? false
          wechatOAuthEnabled.value = isWeChatWebOAuthEnabled(settings)
          wechatOAuthOpenEnabled.value = typeof settings.wechat_oauth_open_enabled === 'boolean'
            ? settings.wechat_oauth_open_enabled
            : undefined
          wechatOAuthMPEnabled.value = typeof settings.wechat_oauth_mp_enabled === 'boolean'
            ? settings.wechat_oauth_mp_enabled
            : undefined
          oidcOAuthEnabled.value = settings.oidc_oauth_enabled ?? false
          oidcOAuthProviderName.value = settings.oidc_oauth_provider_name || 'OIDC'
          passkeyEnabled.value = settings.passkey_enabled === true
        })
        .catch((error) => {
          console.error('Failed to load settings:', error)
        })

      await Promise.all([profileRefresh, settingsLoad])
    })

    return { t, user, linuxdoOAuthEnabled, dingtalkOAuthEnabled, oidcOAuthEnabled, oidcOAuthProviderName, wechatOAuthEnabled, wechatOAuthOpenEnabled, wechatOAuthMPEnabled, contactInfo, systemDefaultThreshold, balanceLowNotifyEnabled, passkeyEnabled }
  })
  const { t, user, linuxdoOAuthEnabled, dingtalkOAuthEnabled, oidcOAuthEnabled, oidcOAuthProviderName, wechatOAuthEnabled, wechatOAuthOpenEnabled, wechatOAuthMPEnabled, contactInfo, systemDefaultThreshold, balanceLowNotifyEnabled, passkeyEnabled } = $s
  return (
    <>
      <div className={cls("space-y-6", className)} data-testid="profile-shell">
              <ProfileInfoCard user={user.value}
                groupBalances={groupBalances}
                linuxdoEnabled={linuxdoOAuthEnabled.value}
                dingtalkEnabled={dingtalkOAuthEnabled.value}
                oidcEnabled={oidcOAuthEnabled.value}
                oidcProviderName={oidcOAuthProviderName.value}
                wechatEnabled={wechatOAuthEnabled.value}
                wechatOpenEnabled={wechatOAuthOpenEnabled.value}
                wechatMpEnabled={wechatOAuthMPEnabled.value} />
              {contactInfo.value ? <div className="card workspace-shell bg-primary-50/[0.15] p-5 sm:p-6 dark:bg-primary-900/20">
                  <div className="flex items-center gap-4">
                    <div className="shrink-0 rounded-lg bg-primary-100/[0.15] p-3 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400"><Icon name="chat" size="lg" /></div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-primary-800 dark:text-primary-200">{t('common.contactSupport')}</h3>
                      <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{contactInfo.value}</p>
                    </div>
                  </div>
                </div> : null}
              <ProfilePasswordForm className="workspace-shell" />
              {user.value && balanceLowNotifyEnabled.value ? <ProfileBalanceNotifyCard className="workspace-shell"
                  enabled={user.value.balance_notify_enabled ?? true}
                  threshold={user.value.balance_notify_threshold}
                  extraEmails={user.value.balance_notify_extra_emails ?? []}
                  systemDefaultThreshold={systemDefaultThreshold.value}
                  userEmail={user.value.email} /> : null}
              <ProfileTotpCard className="workspace-shell" />
              <ProfilePasskeyCard className="workspace-shell" enabled={passkeyEnabled.value} />
            </div>
    </>
  )
}
