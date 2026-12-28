import type { PublicSettings } from '@/types'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { resolveWeChatOAuthStart, type OAuthLoginStart } from '@/api/auth'
import { useAppStore } from '@/stores/app'
import { resolveAffiliateReferralCode, storeOAuthAffiliateCode } from '@/utils/oauthAffiliate'
import { OAuthDivider } from './OAuthDivider'

export function WechatOAuthSection({ settings, disabled, affCode, showDivider = true, onStart }: {
  settings?: PublicSettings; disabled?: boolean; affCode?: string; showDivider?: boolean; onStart(request: OAuthLoginStart): void
}) {
  const { t, i18n } = useTranslation()
  const [query] = useSearchParams()
  const cachedPublicSettings = useAppStore(state => state.cachedPublicSettings)
  const publicSettingsLoaded = useAppStore(state => state.publicSettingsLoaded)
  const providerName = t('auth.wechatProviderName')
  const resolvedStart = resolveWeChatOAuthStart(settings ?? cachedPublicSettings)
  const buttonDisabled = !!disabled || resolvedStart.mode === null
  const localizeHint = (zh: string, en: string) => (i18n.language.startsWith('zh') ? zh : en)

  let disabledHint = ''
  if (!disabled) {
    switch (resolvedStart.unavailableReason) {
      case 'external_browser_required': disabledHint = t('auth.oauthFlow.wechatSystemBrowserOnly'); break
      case 'wechat_browser_required': disabledHint = t('auth.oauthFlow.wechatBrowserOnly'); break
      case 'native_app_required':
        disabledHint = localizeHint(
          '当前仅配置微信移动应用登录，需要在原生 App 中通过微信 SDK 发起授权。',
          'This site only has WeChat mobile app login configured. Continue from the native app through the WeChat SDK.',
        )
        break
      case 'not_configured': disabledHint = t('auth.oauthFlow.wechatNotConfigured'); break
      default: disabledHint = ''
    }
  }

  useEffect(() => {
    const state = useAppStore.getState()
    if (!settings && !state.cachedPublicSettings && !state.publicSettingsLoaded) void state.fetchPublicSettings()
  }, [settings, publicSettingsLoaded])

  function startLogin() {
    if (buttonDisabled || !resolvedStart.mode) return
    const redirectTo = query.get('redirect') || '/dashboard'
    storeOAuthAffiliateCode(resolveAffiliateReferralCode(affCode, query.get('aff'), query.get('aff_code')))
    onStart({ provider: 'wechat', params: { mode: resolvedStart.mode, redirect: redirectTo } })
  }

  return (
    <div className="space-y-4">
      <button type="button" disabled={buttonDisabled} className="btn btn-secondary w-full" onClick={startLogin}>
        <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-green-100/[0.15] text-xs font-semibold text-green-700 dark:bg-green-900/30 dark:text-green-300">W</span>
        {t('auth.oidc.signIn', { providerName })}
      </button>
      {disabledHint && <p data-testid="wechat-oauth-hint" className="text-sm text-amber-600 dark:text-amber-400">{disabledHint}</p>}
      {showDivider && <OAuthDivider />}
    </div>
  )
}
