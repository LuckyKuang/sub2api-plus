// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/ProfileIdentityBindingsSection.vue
import { useSetup, ref, reactive, computed, watch, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/lib/vueSupportDirectives'
import { useRoute } from '@/lib/vueCompatServices'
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
import { useAppStore } from '@/lib/vueCompatServices'
import { useUserView as useAuthStore } from '@/lib/vueCompatServices'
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

export default function ProfileIdentityBindingsSection(rawProps: Props) {
  const props = withDefaults(rawProps, {
    linuxdoEnabled: false,
    dingtalkEnabled: false,
    oidcEnabled: false,
    oidcProviderName: 'OIDC',
    wechatEnabled: false,
    wechatOpenEnabled: undefined,
    wechatMpEnabled: undefined,
    embedded: false,
    compact: false,
  })
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const route = useRoute()
    const appStore = useAppStore()
    const authStore = useAuthStore()

    const localUser = ref<User | null>(null)
    const isSendingEmailCode = ref(false)
    const isBindingEmail = ref(false)
    const isEmailBindingFormDirty = ref(false)
    const isEmailFormExpanded = ref(!props.compact)
    const unbindingProvider = ref<BindableProvider | null>(null)
    const emailBindingForm = reactive({
      email: '',
      verifyCode: '',
      password: '',
    })

    function resetEmailBindingForm(user: User | null): void {
      emailBindingForm.email =
        typeof user?.email === 'string' && !user.email.endsWith('.invalid') ? user.email : ''
      emailBindingForm.verifyCode = ''
      emailBindingForm.password = ''
      isEmailBindingFormDirty.value = false
    }

    watch(
      () => props.user,
      (user, previousUser) => {
        localUser.value = null
        // Profile polling must not overwrite an in-progress email verification flow.
        if (user?.id !== previousUser?.id || !isEmailBindingFormDirty.value) {
          resetEmailBindingForm(user)
        }
      },
      { immediate: true }
    )

    watch(
      () => props.compact,
      (value) => {
        if (!value) {
          isEmailFormExpanded.value = true
        }
      },
      { immediate: true }
    )

    const currentUser = computed(() => localUser.value ?? props.user)
    const compact = computed(() => props.compact)
    const rowClass = computed(() =>
      props.embedded
        ? 'surface-subcard p-4'
        : 'px-6 py-5'
    )
    const emailBound = computed(() => getBindingStatus('email'))
    const showEmailForm = computed(() => !compact.value || isEmailFormExpanded.value)
    const emailPasswordPlaceholder = computed(() =>
      emailBound.value
        ? t('profile.authBindings.replaceEmailPasswordPlaceholder')
        : t('profile.authBindings.passwordPlaceholder')
    )
    const emailSubmitActionLabel = computed(() =>
      emailBound.value
        ? t('profile.authBindings.confirmEmailReplaceAction')
        : t('profile.authBindings.confirmEmailBindAction')
    )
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

    const wechatOAuthSettings = computed<WeChatOAuthPublicSettings | null>(() => {
      const cachedSettings = resolveLegacyCompatibleWeChatSettings(appStore.cachedPublicSettings)
      if (cachedSettings) {
        return cachedSettings
      }

      return resolveLegacyCompatibleWeChatSettings({
        wechat_oauth_enabled: props.wechatEnabled,
        wechat_oauth_open_enabled: props.wechatOpenEnabled,
        wechat_oauth_mp_enabled: props.wechatMpEnabled,
      })
    })

    const resolvedWeChatBinding = computed(() => resolveWeChatOAuthStartStrict(wechatOAuthSettings.value))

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

    function getBindingStatus(provider: UserAuthProvider): boolean {
      return getBindingStatusForUser(currentUser.value, provider)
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

    function getBindingDetails(provider: UserAuthProvider): UserAuthBindingStatus | null {
      const binding = currentUser.value?.auth_bindings?.[provider] ?? currentUser.value?.identity_bindings?.[provider]
      if (!binding || typeof binding === 'boolean') {
        return null
      }
      return binding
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

    function isProviderEnabledForBinding(provider: BindableProvider): boolean {
      if (provider === 'linuxdo') {
        return props.linuxdoEnabled
      }
      if (provider === 'dingtalk') {
        return props.dingtalkEnabled
      }
      if (provider === 'oidc') {
        return props.oidcEnabled
      }
      return resolvedWeChatBinding.value.mode !== null
    }

    const providerItems = computed(() => [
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
    ])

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

    function providerSummary(provider: UserAuthProvider): string {
      if (provider === 'email') {
        return getDisplayableEmail(currentUser.value)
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
      isEmailFormExpanded.value = !isEmailFormExpanded.value
    }

    function startBinding(provider: UserAuthProvider): void {
      if (provider === 'email') {
        return
      }
      startOAuthBinding(provider, {
        redirectTo: route.fullPath || '/profile',
        wechatOAuthSettings: provider === 'wechat' ? wechatOAuthSettings.value : null,
      })
    }

    function applyUpdatedUser(user: User): void {
      localUser.value = user
      authStore.user = user
    }

    async function handleUnbind(provider: BindableProvider, providerLabel: string): Promise<void> {
      unbindingProvider.value = provider
      try {
        const user = await unbindAuthIdentity(provider)
        applyUpdatedUser(user)
        appStore.showSuccess(t('profile.authBindings.unbindSuccess', { providerName: providerLabel }))
      } catch (error) {
        appStore.showError((error as { message?: string }).message || t('common.tryAgain'))
      } finally {
        unbindingProvider.value = null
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
        appStore.showError(t('auth.emailRequired'))
        return false
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBindingForm.email)) {
        appStore.showError(t('auth.invalidEmail'))
        return false
      }
      if (requireCode && !emailBindingForm.verifyCode) {
        appStore.showError(t('auth.codeRequired'))
        return false
      }
      if (requireCode && !emailBindingForm.password) {
        appStore.showError(t('auth.passwordRequired'))
        return false
      }
      if (requireCode && !emailBound.value && emailBindingForm.password.length < 6) {
        appStore.showError(t('auth.passwordMinLength'))
        return false
      }
      return true
    }

    async function sendEmailCode(): Promise<void> {
      if (!validateEmailBindingForm(false)) {
        return
      }

      isEmailBindingFormDirty.value = true
      isSendingEmailCode.value = true
      try {
        await sendEmailBindingCode(emailBindingForm.email)
        appStore.showSuccess(t('profile.authBindings.codeSentTo', { email: emailBindingForm.email }))
      } catch (error) {
        appStore.showError((error as { message?: string }).message || t('auth.sendCodeFailed'))
      } finally {
        isSendingEmailCode.value = false
      }
    }

    async function bindEmail(): Promise<void> {
      if (!validateEmailBindingForm(true)) {
        return
      }

      isEmailBindingFormDirty.value = true
      isBindingEmail.value = true
      try {
        const user = await bindEmailIdentity({
          email: emailBindingForm.email,
          verify_code: emailBindingForm.verifyCode,
          password: emailBindingForm.password,
        })
        const replacingBoundEmail = emailBound.value
        applyUpdatedUser(user)
        resetEmailBindingForm(user)
        if (compact.value) {
          isEmailFormExpanded.value = false
        }
        appStore.showSuccess(
          replacingBoundEmail
            ? t('profile.authBindings.replaceSuccess')
            : t('profile.authBindings.bindSuccess')
        )
      } catch (error) {
        appStore.showError((error as { message?: string }).message || t('common.tryAgain'))
      } finally {
        isBindingEmail.value = false
      }
    }

    return { t, providerIconClass, providerInitial, providerSummary, bindingCountLabel, bindingNote, hasBindingDetails, emailBindingForm, sendEmailCode, bindEmail, toggleEmailForm, startBinding, handleUnbindForItem, providerItems, rowClass, isSendingEmailCode, isBindingEmail, isEmailBindingFormDirty, emailPasswordPlaceholder, emailSubmitActionLabel, showEmailForm, compact, unbindingProvider }
  }, props)
  const { t, providerIconClass, providerInitial, providerSummary, bindingCountLabel, bindingNote, hasBindingDetails, emailBindingForm, sendEmailCode, bindEmail, toggleEmailForm, startBinding, handleUnbindForItem, providerItems, rowClass, isSendingEmailCode, isBindingEmail, isEmailBindingFormDirty, emailPasswordPlaceholder, emailSubmitActionLabel, showEmailForm, compact, unbindingProvider } = $s
  return (
    <>
      <div data-support-readonly="" className={cls(props.embedded ? 'space-y-4' : 'card overflow-hidden', props.className)}>
              {!props.embedded ? <div className="border-b border-[var(--surface-edge)] px-6 py-4">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.authBindings.title')}</h2>
                  <p className="mt-1 text-sm surface-muted">{t('profile.authBindings.description')}</p>
                </div> : null}
              <div className={cls(props.embedded ? 'space-y-3' : 'divide-y divide-[var(--surface-edge)]')}>
                {props.embedded ? <div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">{t('profile.authBindings.title')}</p>
                    <p className="mt-1 text-sm surface-muted">{t('profile.authBindings.description')}</p>
                  </div> : null}
                {vFor(providerItems.value, (item) => (<div className={cls(rowClass.value)} key={item.provider}>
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
                          {item.provider === 'email' && showEmailForm.value ? <div className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_auto]" data-testid="profile-binding-email-form">
                              <input className="input"
                                data-testid="profile-binding-email-input"
                                type="email"
                                placeholder={t('profile.authBindings.emailPlaceholder')}
                                disabled={isSendingEmailCode.value || isBindingEmail.value}
                                onInput={($event: any) => isEmailBindingFormDirty.value = true}
                                value={emailBindingForm.email ?? ''}
                                onChange={($event: any) => { emailBindingForm.email = $event.target.value.trim() }} />
                              <button className="btn btn-secondary btn-sm"
                                data-testid="profile-binding-email-send-code"
                                type="button"
                                disabled={isSendingEmailCode.value || isBindingEmail.value}
                                onClick={sendEmailCode}>
                                {isSendingEmailCode.value
                            ? t('common.loading')
                            : t('profile.authBindings.sendCodeAction')}
                              </button>
                              <input className="input"
                                data-testid="profile-binding-email-code-input"
                                type="text"
                                inputMode="numeric"
                                maxLength="6"
                                placeholder={t('profile.authBindings.codePlaceholder')}
                                disabled={isBindingEmail.value}
                                onInput={($event: any) => isEmailBindingFormDirty.value = true}
                                value={emailBindingForm.verifyCode ?? ''}
                                onChange={($event: any) => { emailBindingForm.verifyCode = $event.target.value.trim() }} />
                              <input className="input"
                                data-testid="profile-binding-email-password-input"
                                type="password"
                                placeholder={emailPasswordPlaceholder.value}
                                disabled={isBindingEmail.value}
                                onInput={($event: any) => isEmailBindingFormDirty.value = true}
                                value={emailBindingForm.password ?? ''}
                                onChange={($event: any) => { emailBindingForm.password = $event.target.value }} />
                              <button className="btn btn-primary btn-sm sm:col-span-2"
                                data-testid="profile-binding-email-submit"
                                type="button"
                                disabled={isBindingEmail.value}
                                onClick={bindEmail}>
                                {isBindingEmail.value
                            ? t('common.loading')
                            : emailSubmitActionLabel.value}
                              </button>
                            </div> : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-3">
                        {item.provider === 'email' && compact.value ? <button className="btn btn-secondary btn-sm" data-testid="profile-binding-email-toggle" type="button" onClick={toggleEmailForm}>
                            {showEmailForm.value
                        ? t('profile.authBindings.hideEmailFormAction')
                        : t('profile.authBindings.manageEmailAction')}
                          </button> : null}
                        {item.canBind ? <button className="btn btn-primary btn-sm"
                            data-testid={`profile-binding-${item.provider}-action`}
                            type="button"
                            onClick={($event: any) => startBinding(item.provider)}>{t('profile.authBindings.bindAction', { providerName: item.label })}</button> : null}
                        {item.canUnbind ? <button className="btn btn-secondary btn-sm"
                            data-testid={`profile-binding-${item.provider}-unbind`}
                            type="button"
                            disabled={unbindingProvider.value === item.provider}
                            onClick={($event: any) => handleUnbindForItem(item.provider, item.label)}>
                            {unbindingProvider.value === item.provider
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
