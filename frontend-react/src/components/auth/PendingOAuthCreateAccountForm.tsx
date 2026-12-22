import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { sendPendingOAuthVerifyCode } from '@/api/auth'
import { requestMessage } from '@/features/auth/auth-utils'
import { CaptchaWidget, type CaptchaHandle, type CaptchaProof } from '@/features/auth/components/CaptchaWidget'
import { useAppStore } from '@/stores/app'
import type { PublicSettings } from '@/types'

export interface PendingAccountInput {
  email: string
  password: string
  verifyCode: string
  invitationCode?: string
  turnstileToken?: string
  tencentCaptchaTicket?: string
  tencentCaptchaRandstr?: string
}

interface Props {
  provider: string
  initialEmail: string
  settings: PublicSettings
  busy: boolean
  onSubmit(input: PendingAccountInput): Promise<void>
  onSwitchToBind(email: string): void
}

export function PendingOAuthCreateAccountForm({ provider, initialEmail, settings, busy, onSubmit, onSwitchToBind }: Props) {
  const { t } = useTranslation()
  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [verifyCode, setVerifyCode] = useState('')
  const [invitation, setInvitation] = useState('')
  const [sending, setSending] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [proof, setProof] = useState<CaptchaProof | null>(null)
  const captcha = useRef<CaptchaHandle>(null)
  const mounted = useRef(true)
  const pending = useRef(false)
  const prefix = provider + '-create-account-'
  const verifyEmail = settings.email_verify_enabled !== false
  const inviteOnly = settings.invitation_code_enabled === true
  const turnstile = settings.turnstile_enabled === true
  const tencent = settings.tencent_captcha_enabled && !!settings.tencent_captcha_app_id
  const aliyun = settings.aliyun_captcha_enabled && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
  const challenge = tencent || aliyun
  const locked = busy || submitting
  const missingProof = turnstile && !proof?.token
  const incomplete = !email.trim() || password.length < 6 || (inviteOnly && !invitation.trim())

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown(seconds => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  function invalidate(message: string) {
    if (!mounted.current) return
    setProof(null)
    useAppStore.getState().showError(message)
  }

  async function perform(action: 'send' | 'create') {
    if (pending.current || locked || !email.trim()) return
    if (action === 'send' ? !verifyEmail || countdown > 0 : incomplete) return
    if (missingProof) { useAppStore.getState().showError(t('auth.completeVerification')); return }
    pending.current = true
    const setWorking = action === 'send' ? setSending : setSubmitting
    setWorking(true)
    try {
      const ticket = challenge ? await captcha.current?.verifyAction() : proof
      if (!mounted.current || (challenge && !ticket)) return
      if (action === 'send') {
        setSent(false)
        const response = await sendPendingOAuthVerifyCode({
          email: email.trim(),
          ...(ticket && tencent ? { tencent_captcha_ticket: ticket.token, tencent_captcha_randstr: ticket.randstr } : {}),
          ...(ticket && (turnstile || aliyun) ? { turnstile_token: ticket.token } : {}),
        })
        if (!mounted.current) return
        setSent(true)
        setCountdown(Math.max(0, response.countdown))
      } else {
        await onSubmit({
          email: email.trim(), password, verifyCode: verifyEmail ? verifyCode.trim() : '',
          ...(inviteOnly ? { invitationCode: invitation.trim() } : {}),
          ...(ticket && tencent ? { tencentCaptchaTicket: ticket.token, tencentCaptchaRandstr: ticket.randstr } : {}),
          ...(ticket && (turnstile || aliyun) ? { turnstileToken: ticket.token } : {}),
        })
      }
    } catch (error) {
      if (mounted.current) useAppStore.getState().showError(requestMessage(error, t(action === 'send' ? 'auth.sendCodeFailed' : 'auth.loginFailed')))
    } finally {
      pending.current = false
      if (mounted.current) {
        setWorking(false)
        setProof(null)
        captcha.current?.reset()
      }
    }
  }

  return <form className="space-y-3" onSubmit={event => { event.preventDefault(); void perform('create') }}>
    <input value={email} onChange={event => setEmail(event.target.value)} data-testid={prefix + 'email'} type="email" autoComplete="email"
      aria-label={t('auth.emailLabel')} className="input w-full" placeholder={t('auth.emailPlaceholder')} disabled={locked || sending} />
    <input value={password} onChange={event => setPassword(event.target.value)} data-testid={prefix + 'password'} type="password" autoComplete="new-password"
      aria-label={t('auth.passwordLabel')} className="input w-full" placeholder={t('auth.passwordPlaceholder')} disabled={locked} />
    {((turnstile && settings.turnstile_site_key) || challenge) && <CaptchaWidget ref={captcha} settings={settings} onVerify={setProof}
      onExpire={() => invalidate(t('auth.turnstileExpired'))} onError={() => invalidate(t('auth.turnstileFailed'))} />}
    {verifyEmail && <>
      <div className="flex gap-3">
        <input value={verifyCode} onChange={event => setVerifyCode(event.target.value)} data-testid={prefix + 'verify-code'} type="text"
          aria-label={t('auth.verificationCode')} inputMode="numeric" maxLength={6} className="input min-w-0 flex-1" placeholder="123456" disabled={locked} />
        <button type="button" data-testid={prefix + 'send-code'} className="btn btn-secondary shrink-0"
          disabled={locked || sending || countdown > 0 || !email.trim() || missingProof} onClick={() => void perform('send')}>
          {sending ? t('auth.sendingCode') : countdown > 0 ? t('auth.resendCountdown', { countdown }) : t('auth.sendCode')}
        </button>
      </div>
      {sent ? <p className="text-sm text-green-600 dark:text-green-400">{t('auth.codeSentSuccess')}</p>
        : <p className="text-xs surface-muted">{t('auth.verificationCodeHint')}</p>}
    </>}
    {inviteOnly && <input value={invitation} onChange={event => setInvitation(event.target.value)} data-testid={prefix + 'invitation-code'}
      aria-label={t('auth.invitationCodeLabel')} type="text" className="input w-full" placeholder={t('auth.invitationCodePlaceholder')} disabled={locked} />}
    <button type="submit" data-testid={prefix + 'submit'} className="btn btn-primary w-full" disabled={locked || sending || incomplete || missingProof}>
      {locked ? t('common.processing') : t('auth.createAccount')}
    </button>
    <button type="button" className="btn btn-secondary w-full" disabled={locked} onClick={() => onSwitchToBind(email.trim())}>
      {t('auth.alreadyHaveAccount')}
    </button>
  </form>
}
