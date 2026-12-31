/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { adminSupportContext } from '@/utils/adminSupportContext'
import {
  hasExplicitWeChatOAuthCapabilities,
  resolveWeChatOAuthStartStrict,
  type WeChatOAuthPublicSettings,
} from '@/api/auth'
import {
  bindEmailIdentity,
  sendEmailBindingCode,
  startOAuthBinding,
  unbindAuthIdentity,
} from '@/api/user'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import type { User, UserAuthBindingStatus, UserAuthProvider } from '@/types'
import { Icon } from '@/components/common/Icon'

type BindableProvider = Exclude<UserAuthProvider, 'email'>

interface Props {
    user: User | null
    linuxdoEnabled?: boolean
    dingtalkEnabled?: boolean
    oidcEnabled?: boolean
    oidcProviderName?: string
    wechatEnabled?: boolean
    wechatOpenEnabled?: boolean
    wechatMpEnabled?: boolean
    embedded?: boolean
    compact?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const legacyBindingNoteKeys: Record<string, string> = {
  'Primary account email is managed from the profile form.':
    'profile.authBindings.notes.emailManagedFromProfile',
  'You can unbind this sign-in method.': 'profile.authBindings.notes.canUnbind',
  'Bind another sign-in method before unbinding.':
    'profile.authBindings.notes.bindAnotherBeforeUnbind',
}

function resolveLegacyCompatibleWeChatSettings(
  settings: WeChatOAuthPublicSettings | null | undefined
): (WeChatOAuthPublicSettings & {
  wechat_oauth_open_enabled: boolean
  wechat_oauth_mp_enabled: boolean
}) | null {
  if (!settings) {
    return null
  }

  if (hasExplicitWeChatOAuthCapabilities(settings)) {
    return settings
  }

  if (typeof settings.wechat_oauth_enabled !== 'boolean') {
    return null
  }

  return {
    ...settings,
    wechat_oauth_open_enabled: settings.wechat_oauth_enabled,
    wechat_oauth_mp_enabled: settings.wechat_oauth_enabled,
  }
}

function normalizeBindingStatus(binding: boolean | UserAuthBindingStatus | undefined): boolean | null {
  if (typeof binding === 'boolean') {
    return binding
  }
  if (!binding) {
    return null
  }
  if (typeof binding.bound === 'boolean') {
    return binding.bound
  }
  return Boolean(binding.provider_subject || binding.issuer || binding.provider_key)
}

function getBindingStatusForUser(user: User | null | undefined, provider: UserAuthProvider): boolean {
  if (provider === 'email') {
    if (typeof user?.email_bound === 'boolean') {
      return user.email_bound
    }
    const nested = user?.auth_bindings?.email ?? user?.identity_bindings?.email
    const normalized = normalizeBindingStatus(nested)
    return normalized ?? false
  }

  const directFlag = user?.[`${provider}_bound` as keyof User]
  if (typeof directFlag === 'boolean') {
    return directFlag
  }

  const nested = user?.auth_bindings?.[provider] ?? user?.identity_bindings?.[provider]
  const normalized = normalizeBindingStatus(nested)
  return normalized ?? false
}

function getDisplayableEmail(user: User | null | undefined): string {
  const email = user?.email?.trim() || ''
  if (!email) {
    return ''
  }
  if (email.endsWith('.invalid') && !getBindingStatusForUser(user, 'email')) {
    return ''
  }
  return email
}

function providerInitial(provider: UserAuthProvider): string {
  if (provider === 'linuxdo') {
    return 'L'
  }
  if (provider === 'dingtalk') {
    return 'D'
  }
  if (provider === 'wechat') {
    return 'W'
  }
  if (provider === 'oidc') {
    return 'O'
  }
  return 'E'
}

function providerIconClass(provider: UserAuthProvider): string {
  if (provider === 'linuxdo') {
    return 'bg-orange-100/[0.15] text-orange-600 dark:bg-orange-900/20 dark:text-orange-300'
  }
  if (provider === 'dingtalk') {
    return 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/20 dark:text-blue-300'
  }
  if (provider === 'wechat') {
    return 'bg-green-100/[0.15] text-green-600 dark:bg-green-900/20 dark:text-green-300'
  }
  if (provider === 'oidc') {
    return 'bg-sky-100/[0.15] text-sky-600 dark:bg-sky-900/20 dark:text-sky-300'
  }
  return 'bg-primary-100/[0.15] text-primary-600 dark:bg-primary-900/20 dark:text-primary-300'
}

export default function ProfileIdentityBindingsSection(rawProps: Props) {
  const props = {
    ...rawProps,
    linuxdoEnabled: rawProps.linuxdoEnabled ?? false,
    dingtalkEnabled: rawProps.dingtalkEnabled ?? false,
    oidcEnabled: rawProps.oidcEnabled ?? false,
    oidcProviderName: rawProps.oidcProviderName ?? 'OIDC',
    wechatEnabled: rawProps.wechatEnabled ?? false,
    wechatOpenEnabled: rawProps.wechatOpenEnabled,
    wechatMpEnabled: rawProps.wechatMpEnabled,
    embedded: rawProps.embedded ?? false,
    compact: rawProps.compact ?? false,
  }
  const { t } = useTranslation()
  const location = useLocation()
  const cachedPublicSettings = useAppStore(state => state.cachedPublicSettings)

  const [localUser, setLocalUser] = useState<User | null>(null)
  const [isSendingEmailCode, setIsSendingEmailCode] = useState(false)
  const [isBindingEmail, setIsBindingEmail] = useState(false)
  const isEmailBindingFormDirty = useRef(false)
  const [isEmailFormExpanded, setIsEmailFormExpanded] = useState(!props.compact)
  const [unbindingProvider, setUnbindingProvider] = useState<BindableProvider | null>(null)
  const [emailBindingForm, setEmailBindingForm] = useState({
    email: '',
    verifyCode: '',
    password: '',
  })

  function resetEmailBindingForm(user: User | null): void {
    setEmailBindingForm({
      email: typeof user?.email === 'string' && !user.email.endsWith('.invalid') ? user.email : '',
      verifyCode: '',
      password: '',
    })
    isEmailBindingFormDirty.current = false
  }

  const previousUser = useRef<User | null | undefined>(undefined)
  useEffect(() => {
    const user = props.user
    const previous = previousUser.current
    previousUser.current = user
    setLocalUser(null)
    // Profile polling must not overwrite an in-progress email verification flow.
    if (user?.id !== previous?.id || !isEmailBindingFormDirty.current) {
      resetEmailBindingForm(user)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.user])

  useEffect(() => {
    if (!props.compact) {
      setIsEmailFormExpanded(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.compact])

  const currentUser = localUser ?? props.user
  const compact = props.compact
  const rowClass = props.embedded
    ? 'surface-subcard p-4'
    : 'px-6 py-5'

  const wechatOAuthSettings = (() => {
    const cachedSettings = resolveLegacyCompatibleWeChatSettings(cachedPublicSettings)
    if (cachedSettings) {
      return cachedSettings
    }

    return resolveLegacyCompatibleWeChatSettings({
      wechat_oauth_enabled: props.wechatEnabled,
      wechat_oauth_open_enabled: props.wechatOpenEnabled,
      wechat_oauth_mp_enabled: props.wechatMpEnabled,
    })
  })()
  const resolvedWeChatBinding = resolveWeChatOAuthStartStrict(wechatOAuthSettings)

  function getBindingStatus(provider: UserAuthProvider): boolean {
    return getBindingStatusForUser(currentUser, provider)
  }

  function getBindingDetails(provider: UserAuthProvider): UserAuthBindingStatus | null {
    const binding = currentUser?.auth_bindings?.[provider] ?? currentUser?.identity_bindings?.[provider]
    if (!binding || typeof binding === 'boolean') {
      return null
    }
    return binding
  }

  function isProviderEnabledForBinding(provider: BindableProvider): boolean {
    if (provider === 'linuxdo') {
      return props.linuxdoEnabled ?? false
    }
    if (provider === 'dingtalk') {
      return props.dingtalkEnabled ?? false
    }
    if (provider === 'oidc') {
      return props.oidcEnabled ?? false
    }
    return resolvedWeChatBinding.mode !== null
  }

  const emailBound = getBindingStatus('email')
  const showEmailForm = !compact || isEmailFormExpanded
  const emailPasswordPlaceholder = emailBound
    ? t('profile.authBindings.replaceEmailPasswordPlaceholder')
    : t('profile.authBindings.passwordPlaceholder')
  const emailSubmitActionLabel = emailBound
    ? t('profile.authBindings.confirmEmailReplaceAction')
    : t('profile.authBindings.confirmEmailBindAction')

  const providerItems = [
    {
      provider: 'email' as const,
      label: t('profile.authBindings.providers.email'),
      bound: getBindingStatus('email'),
      canBind: false,
      canUnbind: false,
      details: getBindingDetails('email'),
    },
    {
      provider: 'linuxdo' as const,
      label: t('profile.authBindings.providers.linuxdo'),
      bound: getBindingStatus('linuxdo'),
      canBind:
        !getBindingStatus('linuxdo') &&
        isProviderEnabledForBinding('linuxdo') &&
        (getBindingDetails('linuxdo')?.can_bind ?? true),
      canUnbind: Boolean(getBindingStatus('linuxdo') && getBindingDetails('linuxdo')?.can_unbind),
      details: getBindingDetails('linuxdo'),
    },
    {
      provider: 'dingtalk' as const,
      label: t('profile.authBindings.providers.dingtalk'),
      bound: getBindingStatus('dingtalk'),
      canBind:
        !getBindingStatus('dingtalk') &&
        isProviderEnabledForBinding('dingtalk') &&
        (getBindingDetails('dingtalk')?.can_bind ?? true),
      canUnbind: Boolean(getBindingStatus('dingtalk') && getBindingDetails('dingtalk')?.can_unbind),
      details: getBindingDetails('dingtalk'),
    },
    {
      provider: 'oidc' as const,
      label: t('profile.authBindings.providers.oidc', { providerName: props.oidcProviderName }),
      bound: getBindingStatus('oidc'),
      canBind:
        !getBindingStatus('oidc') &&
        isProviderEnabledForBinding('oidc') &&
        (getBindingDetails('oidc')?.can_bind ?? true),
      canUnbind: Boolean(getBindingStatus('oidc') && getBindingDetails('oidc')?.can_unbind),
      details: getBindingDetails('oidc'),
    },
    {
      provider: 'wechat' as const,
      label: t('profile.authBindings.providers.wechat'),
      bound: getBindingStatus('wechat'),
      canBind:
        !getBindingStatus('wechat') &&
        isProviderEnabledForBinding('wechat') &&
        (getBindingDetails('wechat')?.can_bind ?? true),
      canUnbind: Boolean(getBindingStatus('wechat') && getBindingDetails('wechat')?.can_unbind),
      details: getBindingDetails('wechat'),
    },
  ]

  function providerSummary(provider: UserAuthProvider): string {
    if (provider === 'email') {
      return getDisplayableEmail(currentUser)
    }
    return ''
  }

  function bindingCountLabel(details: UserAuthBindingStatus | null): string {
    if (!details || typeof details.bound_count !== 'number' || details.bound_count <= 1) {
      return ''
    }
    return t('profile.authBindings.boundCount', { count: details.bound_count })
  }

  function bindingNote(details: UserAuthBindingStatus | null): string {
    if (!details) {
      return ''
    }

    const noteKey = details.note_key?.trim() || legacyBindingNoteKeys[details.note?.trim() || ''] || ''
    if (noteKey) {
      const translated = t(noteKey)
      if (translated !== noteKey) {
        return translated
      }
    }

    return details.note?.trim() || ''
  }

  function hasBindingDetails(
    provider: UserAuthProvider,
    details: UserAuthBindingStatus | null
  ): boolean {
    if (!details) {
      return false
    }

    const showsProviderIdentityDetails =
      provider !== 'email' && Boolean(details.display_name || details.subject_hint)

    return Boolean(showsProviderIdentityDetails || bindingCountLabel(details) || bindingNote(details))
  }

  function toggleEmailForm(): void {
    setIsEmailFormExpanded(v => !v)
  }

  function startBinding(provider: UserAuthProvider): void {
    if (provider === 'email') {
      return
    }
    const fullPath = location.pathname + location.search + location.hash
    startOAuthBinding(provider, {
      redirectTo: fullPath || '/profile',
      wechatOAuthSettings: provider === 'wechat' ? wechatOAuthSettings : null,
    })
  }

  function applyUpdatedUser(user: User): void {
    setLocalUser(user)
    if (!adminSupportContext.value) useAuthStore.setState({ user })
  }

  async function handleUnbind(provider: BindableProvider, providerLabel: string): Promise<void> {
    setUnbindingProvider(provider)
    try {
      const user = await unbindAuthIdentity(provider)
      applyUpdatedUser(user)
      useAppStore.getState().showSuccess(t('profile.authBindings.unbindSuccess', { providerName: providerLabel }))
    } catch (error) {
      useAppStore.getState().showError((error as { message?: string }).message || t('common.tryAgain'))
    } finally {
      setUnbindingProvider(null)
    }
  }

  function handleUnbindForItem(provider: UserAuthProvider, providerLabel: string): void {
    if (provider === 'email') {
      return
    }
    void handleUnbind(provider, providerLabel)
  }

  function validateEmailBindingForm(requireCode: boolean): boolean {
    if (!emailBindingForm.email) {
      useAppStore.getState().showError(t('auth.emailRequired'))
      return false
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBindingForm.email)) {
      useAppStore.getState().showError(t('auth.invalidEmail'))
      return false
    }
    if (requireCode && !emailBindingForm.verifyCode) {
      useAppStore.getState().showError(t('auth.codeRequired'))
      return false
    }
    if (requireCode && !emailBindingForm.password) {
      useAppStore.getState().showError(t('auth.passwordRequired'))
      return false
    }
    if (requireCode && !emailBound && emailBindingForm.password.length < 6) {
      useAppStore.getState().showError(t('auth.passwordMinLength'))
      return false
    }
    return true
  }

  async function sendEmailCode(): Promise<void> {
    if (!validateEmailBindingForm(false)) {
      return
    }

    isEmailBindingFormDirty.current = true
    setIsSendingEmailCode(true)
    try {
      await sendEmailBindingCode(emailBindingForm.email)
      useAppStore.getState().showSuccess(t('profile.authBindings.codeSentTo', { email: emailBindingForm.email }))
    } catch (error) {
      useAppStore.getState().showError((error as { message?: string }).message || t('auth.sendCodeFailed'))
    } finally {
      setIsSendingEmailCode(false)
    }
  }

  async function bindEmail(): Promise<void> {
    if (!validateEmailBindingForm(true)) {
      return
    }

    isEmailBindingFormDirty.current = true
    setIsBindingEmail(true)
    try {
      const user = await bindEmailIdentity({
        email: emailBindingForm.email,
        verify_code: emailBindingForm.verifyCode,
        password: emailBindingForm.password,
      })
      const replacingBoundEmail = emailBound
      applyUpdatedUser(user)
      resetEmailBindingForm(user)
      if (compact) {
        setIsEmailFormExpanded(false)
      }
      useAppStore.getState().showSuccess(
        replacingBoundEmail
          ? t('profile.authBindings.replaceSuccess')
          : t('profile.authBindings.bindSuccess')
      )
    } catch (error) {
      useAppStore.getState().showError((error as { message?: string }).message || t('common.tryAgain'))
    } finally {
      setIsBindingEmail(false)
    }
  }

  return (
    <>
      <div data-support-readonly="" className={cls(props.embedded ? 'space-y-4' : 'card card-enter overflow-hidden', rawProps.className)}>
              {!props.embedded ? <div className="section-head">
                  <div className="card-header-stack">
                    <h2 className="card-title">{t('profile.authBindings.title')}</h2>
                    <p className="card-desc">{t('profile.authBindings.description')}</p>
                  </div>
                </div> : null}
              <div className={cls(props.embedded ? 'space-y-3' : 'divide-y divide-[var(--surface-edge)]')}>
                {props.embedded ? <div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.authBindings.title')}</p>
                    <p className="mt-1 text-sm surface-muted">{t('profile.authBindings.description')}</p>
                  </div> : null}
                {providerItems.map((item) => (<div className={cls(rowClass)} key={item.provider}>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-4">
                        <div className={cls("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold", providerIconClass(item.provider))}>
                          {item.provider === 'email' ? <Icon className="text-current" name="mail" size="sm" /> : <span>{providerInitial(item.provider)}</span>}
                        </div>
                        <div className="min-w-0 flex-1 space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-medium text-gray-900 dark:text-white">{item.label}</h3>
                            <span className={cls(['badge', item.bound ? 'badge-success' : 'badge-gray'])}
                              data-testid={`profile-binding-${item.provider}-status`}>
                              {item.bound
                            ? t('profile.authBindings.status.bound')
                            : t('profile.authBindings.status.notBound')}
                            </span>
                          </div>
                          {providerSummary(item.provider) ? <p className="text-sm surface-muted">{providerSummary(item.provider)}</p> : null}
                          {hasBindingDetails(item.provider, item.details) ? <div className="grid gap-1 text-sm surface-muted">
                              {item.provider !== 'email' && item.details?.display_name ? <p className="font-medium surface-muted">{item.details.display_name}</p> : null}
                              {item.provider !== 'email' && item.details?.subject_hint ? <p>{item.details.subject_hint}</p> : null}
                              {bindingCountLabel(item.details) ? <p>{bindingCountLabel(item.details)}</p> : null}
                              {bindingNote(item.details) ? <p>{bindingNote(item.details)}</p> : null}
                            </div> : null}
                          {item.provider === 'email' && showEmailForm ? <div className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_auto]" data-testid="profile-binding-email-form">
                              <input className="input"
                                data-testid="profile-binding-email-input"
                                type="email"
                                placeholder={t('profile.authBindings.emailPlaceholder')}
                                disabled={isSendingEmailCode || isBindingEmail}
                                onInput={() => { isEmailBindingFormDirty.current = true }}
                                value={emailBindingForm.email ?? ''}
                                onChange={($event: any) => { isEmailBindingFormDirty.current = true; const value = $event.target.value.trim(); setEmailBindingForm(current => ({ ...current, email: value })) }} />
                              <button className="btn btn-secondary btn-sm"
                                data-testid="profile-binding-email-send-code"
                                type="button"
                                disabled={isSendingEmailCode || isBindingEmail}
                                onClick={sendEmailCode}>
                                {isSendingEmailCode
                            ? t('common.loading')
                            : t('profile.authBindings.sendCodeAction')}
                              </button>
                              <input className="input"
                                data-testid="profile-binding-email-code-input"
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                placeholder={t('profile.authBindings.codePlaceholder')}
                                disabled={isBindingEmail}
                                onInput={() => { isEmailBindingFormDirty.current = true }}
                                value={emailBindingForm.verifyCode ?? ''}
                                onChange={($event: any) => { isEmailBindingFormDirty.current = true; const value = $event.target.value.trim(); setEmailBindingForm(current => ({ ...current, verifyCode: value })) }} />
                              <input className="input"
                                data-testid="profile-binding-email-password-input"
                                type="password"
                                placeholder={emailPasswordPlaceholder}
                                disabled={isBindingEmail}
                                onInput={() => { isEmailBindingFormDirty.current = true }}
                                value={emailBindingForm.password ?? ''}
                                onChange={($event: any) => { isEmailBindingFormDirty.current = true; const value = $event.target.value; setEmailBindingForm(current => ({ ...current, password: value })) }} />
                              <button className="btn btn-primary btn-sm sm:col-span-2"
                                data-testid="profile-binding-email-submit"
                                type="button"
                                disabled={isBindingEmail}
                                onClick={bindEmail}>
                                {isBindingEmail
                            ? t('common.loading')
                            : emailSubmitActionLabel}
                              </button>
                            </div> : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-3">
                        {item.provider === 'email' && compact ? <button className="btn btn-secondary btn-sm" data-testid="profile-binding-email-toggle" type="button" onClick={toggleEmailForm}>
                            {showEmailForm
                        ? t('profile.authBindings.hideEmailFormAction')
                        : t('profile.authBindings.manageEmailAction')}
                          </button> : null}
                        {item.canBind ? <button className="btn btn-primary btn-sm"
                            data-testid={`profile-binding-${item.provider}-action`}
                            type="button"
                            onClick={() => startBinding(item.provider)}>{t('profile.authBindings.bindAction', { providerName: item.label })}</button> : null}
                        {item.canUnbind ? <button className="btn btn-secondary btn-sm"
                            data-testid={`profile-binding-${item.provider}-unbind`}
                            type="button"
                            disabled={unbindingProvider === item.provider}
                            onClick={() => handleUnbindForItem(item.provider, item.label)}>
                            {unbindingProvider === item.provider
                        ? t('common.loading')
                        : t('profile.authBindings.unbindAction')}
                          </button> : null}
                      </div>
                    </div>
                  </div>))}
              </div>
            </div>
    </>
  )
}
