import type { ReactNode } from 'react'
import type { PublicSettings } from '@/types'
import { isWeChatWebOAuthEnabled, type OAuthLoginStart } from '@/api/auth'
import { DingTalkOAuthSection } from './DingTalkOAuthSection'
import { EmailOAuthButtons } from './EmailOAuthButtons'
import { LinuxDoOAuthSection } from './LinuxDoOAuthSection'
import { OAuthDivider } from './OAuthDivider'
import { OidcOAuthSection } from './OidcOAuthSection'
import { WechatOAuthSection } from './WechatOAuthSection'

interface OAuthOptionsProps {
  settings: PublicSettings | null
  disabled: boolean
  onStart: (request: OAuthLoginStart) => void
  registration?: { affCode: string; promoCode: string }
  passkey?: ReactNode
}

export function OAuthOptions({ settings, disabled, onStart, registration, passkey }: OAuthOptionsProps) {
  if (!settings) return null
  const wechat = isWeChatWebOAuthEnabled(settings)
  const dingTalk = !registration && settings.dingtalk_oauth_enabled
  const providers = !!registration || !settings.backend_mode_enabled
  const visible = providers && (settings.github_oauth_enabled || settings.google_oauth_enabled ||
    settings.linuxdo_oauth_enabled || dingTalk || wechat || settings.oidc_oauth_enabled)
  if (!visible && !passkey) return null

  const shared = { disabled, onStart, showDivider: false, affCode: registration?.affCode }
  return <div className="space-y-3 pt-1">
    <OAuthDivider />
    {passkey}
    {visible && <>
      <EmailOAuthButtons {...shared} promoCode={registration?.promoCode} githubEnabled={settings.github_oauth_enabled} googleEnabled={settings.google_oauth_enabled} />
      {settings.linuxdo_oauth_enabled && <LinuxDoOAuthSection {...shared} promoCode={registration?.promoCode} />}
      {dingTalk && <DingTalkOAuthSection {...shared} />}
      {wechat && <WechatOAuthSection {...shared} settings={settings} />}
      {settings.oidc_oauth_enabled && <OidcOAuthSection {...shared} providerName={settings.oidc_oauth_provider_name || 'OIDC'} />}
    </>}
  </div>
}
