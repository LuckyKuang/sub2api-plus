/* eslint-disable @typescript-eslint/no-explicit-any */
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import type { User, UserAuthBindingStatus, UserAuthProvider, UserProfileSourceContext } from '@/types'
import type { GroupBalanceSummary } from '@/api/redeem'
import { Icon } from '@/components/common/Icon'
import { GroupBalanceList } from '@/components/user/GroupBalanceList'
import ProfileAvatarCard from './ProfileAvatarCard'
import ProfileEditForm from './ProfileEditForm'
import ProfileIdentityBindingsSection from './ProfileIdentityBindingsSection'

interface Props {
  user: User | null
  groupBalances?: GroupBalanceSummary[]
  linuxdoEnabled?: boolean
  dingtalkEnabled?: boolean
  oidcEnabled?: boolean
  oidcProviderName?: string
  wechatEnabled?: boolean
  wechatOpenEnabled?: boolean
  wechatMpEnabled?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfileInfoCard2(props: Props) {
  const { t } = useTranslation()
  const groupBalances = props.groupBalances ?? []
  const linuxdoEnabled = props.linuxdoEnabled ?? false
  const dingtalkEnabled = props.dingtalkEnabled ?? false
  const oidcEnabled = props.oidcEnabled ?? false
  const oidcProviderName = props.oidcProviderName ?? 'OIDC'
  const wechatEnabled = props.wechatEnabled ?? false
  const wechatOpenEnabled = props.wechatOpenEnabled
  const wechatMpEnabled = props.wechatMpEnabled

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

  function isEmailBound(user: User | null | undefined): boolean {
    if (typeof user?.email_bound === 'boolean') {
      return user.email_bound
    }

    const nested = user?.auth_bindings?.email ?? user?.identity_bindings?.email
    const normalized = normalizeBindingStatus(nested)
    return normalized ?? false
  }

  const avatarUrl = props.user?.avatar_url?.trim() || ''
  const displayName = props.user?.username?.trim() || props.user?.email?.trim() || t('profile.user')
  const primaryEmailDisplay = (() => {
    const email = props.user?.email?.trim() || ''
    if (!email) {
      return ''
    }
    if (email.endsWith('.invalid') && !isEmailBound(props.user)) {
      return ''
    }
    return email
  })()
  const avatarInitial = displayName.charAt(0).toUpperCase() || 'U'
  const memberSinceLabel = (() => {
    const raw = props.user?.created_at?.trim()
    if (!raw) {
      return '-'
    }

    const date = new Date(raw)
    if (Number.isNaN(date.getTime())) {
      return '-'
    }

    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
    }).format(date)
  })()

  const providerLabels: Record<UserAuthProvider, string> = {
    email: t('profile.authBindings.providers.email'),
    linuxdo: t('profile.authBindings.providers.linuxdo'),
    dingtalk: t('profile.authBindings.providers.dingtalk'),
    oidc: t('profile.authBindings.providers.oidc', { providerName: oidcProviderName }),
    wechat: t('profile.authBindings.providers.wechat'),
    github: 'GitHub',
    google: 'Google'
  }

  function formatCurrency(value: number): string {
    return `$${value.toFixed(2)}`
  }

  function normalizeProvider(value: string): UserAuthProvider | null {
    const normalized = value.trim().toLowerCase()
    if (
      normalized === 'email' ||
      normalized === 'linuxdo' ||
      normalized === 'wechat' ||
      normalized === 'github' ||
      normalized === 'google'
    ) {
      return normalized
    }
    if (normalized === 'oidc' || normalized.startsWith('oidc:') || normalized.startsWith('oidc/')) {
      return 'oidc'
    }
    return null
  }

  function readObjectString(source: Record<string, unknown>, ...keys: string[]): string {
    for (const key of keys) {
      const value = source[key]
      if (typeof value === 'string' && value.trim()) {
        return value.trim()
      }
    }
    return ''
  }

  function resolveThirdPartySource(
    rawSource: string | UserProfileSourceContext | null | undefined
  ): { provider: UserAuthProvider; label: string } | null {
    if (!rawSource) {
      return null
    }

    if (typeof rawSource === 'string') {
      const provider = normalizeProvider(rawSource)
      if (!provider || provider === 'email') {
        return null
      }
      return {
        provider,
        label: providerLabels[provider]
      }
    }

    const sourceRecord = rawSource as Record<string, unknown>
    const provider = normalizeProvider(
      readObjectString(sourceRecord, 'provider', 'source', 'provider_type', 'auth_provider')
    )
    if (!provider || provider === 'email') {
      return null
    }

    const explicitLabel = readObjectString(
      sourceRecord,
      'provider_label',
      'label',
      'provider_name',
      'providerName'
    )

    return {
      provider,
      label: explicitLabel || providerLabels[provider]
    }
  }

  const sourceHints = (() => {
    const currentUser = props.user
    if (!currentUser) {
      return []
    }

    const hints: Array<{ key: string; text: string }> = []
    const avatarSource = resolveThirdPartySource(
      currentUser.profile_sources?.avatar ?? currentUser.avatar_source
    )
    const usernameSource = resolveThirdPartySource(
      currentUser.profile_sources?.username ??
        currentUser.profile_sources?.display_name ??
        currentUser.profile_sources?.nickname ??
        currentUser.display_name_source ??
        currentUser.username_source ??
        currentUser.nickname_source
    )

    if (avatarSource) {
      hints.push({
        key: 'avatar',
        text: t('profile.authBindings.source.avatar', { providerName: avatarSource.label })
      })
    }

    if (usernameSource) {
      hints.push({
        key: 'username',
        text: t('profile.authBindings.source.username', { providerName: usernameSource.label })
      })
    }

    return hints
  })()

  return (
    <>
      <div className={cls("space-y-6", props.className)}>
        <section className="card workspace-shell card-enter overflow-hidden" data-testid="profile-overview-hero">
          <div className="section-body md:px-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-indigo-500 text-xl font-bold text-white shadow-sm">
                {avatarUrl ? <img className="h-full w-full object-cover" src={avatarUrl} alt={displayName} /> : <span>{avatarInitial}</span>}
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-2xl font-semibold text-gray-900 dark:text-white">{displayName}</h2>
                    <span className={cls(['badge', props.user?.role === 'admin' ? 'badge-primary' : 'badge-gray'])}>{props.user?.role === 'admin' ? t('profile.administrator') : t('profile.user')}</span>
                    <span className={cls(['badge', props.user?.status === 'active' ? 'badge-success' : 'badge-danger'])}>
                      {props.user?.status === 'active'
                        ? t('common.active')
                        : t('common.disabled')}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <p className="truncate text-sm surface-muted">{primaryEmailDisplay}</p>
                    {sourceHints.length ? <div className="flex flex-wrap gap-2 text-xs surface-muted">
                      {sourceHints.map((hint) => (<span className="inline-flex items-center gap-1 rounded-md border border-[var(--surface-edge)] surface-inset px-2.5 py-1"
                        key={hint.key}><Icon name="link" size="sm" />{" "}{hint.text}</span>))}
                    </div> : null}
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="surface-subcard tone-emerald flex items-center justify-between gap-3 px-[18px] py-3.5" data-testid="profile-overview-metric-balance">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-emerald-500 text-white shadow-sm"><Icon name="creditCard" size="sm" /></span>
                  <p className="min-w-0 truncate text-xs font-medium uppercase tracking-[0.14em] surface-muted">{t('profile.accountBalance')}</p>
                </div>
                <p className="shrink-0 whitespace-nowrap text-lg font-semibold tabular-nums text-gray-900 dark:text-white">{formatCurrency(props.user?.balance || 0)}</p>
              </div>
              <div className="surface-subcard tone-indigo flex items-center justify-between gap-3 px-[18px] py-3.5" data-testid="profile-overview-metric-concurrency">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-indigo-500 text-white shadow-sm"><Icon name="bolt" size="sm" /></span>
                  <p className="min-w-0 truncate text-xs font-medium uppercase tracking-[0.14em] surface-muted">{t('profile.concurrencyLimit')}</p>
                </div>
                <p className="shrink-0 whitespace-nowrap text-lg font-semibold tabular-nums text-gray-900 dark:text-white">{props.user?.concurrency || 0}</p>
              </div>
              <div className="surface-subcard tone-cyan flex items-center justify-between gap-3 px-[18px] py-3.5" data-testid="profile-overview-metric-member-since">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-cyan-500 text-white shadow-sm"><Icon name="calendar" size="sm" /></span>
                  <p className="min-w-0 truncate text-xs font-medium uppercase tracking-[0.14em] surface-muted">{t('profile.memberSince')}</p>
                </div>
                <p className="shrink-0 whitespace-nowrap text-lg font-semibold tabular-nums text-gray-900 dark:text-white">{memberSinceLabel}</p>
              </div>
            </div>
            {groupBalances.length ? <div className="mt-6 border-t border-[var(--surface-edge)] pt-5" data-testid="profile-group-balances">
              <GroupBalanceList balances={groupBalances} compact />
            </div> : null}
          </div>
        </section>
        <div className="space-y-6">
          <div className="space-y-6" data-testid="profile-main-column">
            <section className="card workspace-shell overflow-hidden" data-testid="profile-basics-panel">
              <div className="section-head">
                <div className="card-header-stack">
                  <h3 className="card-title">{t('profile.basicsTitle')}</h3>
                  <p className="card-desc">{t('profile.basicsDescription')}</p>
                </div>
              </div>
              <div className="section-body grid gap-5 sm:grid-cols-1 md:grid-cols-2">
                <div className="surface-subcard p-5"><ProfileAvatarCard user={props.user} embedded /></div>
                <div className="surface-subcard p-5"><ProfileEditForm initialUsername={props.user?.username || ''} embedded /></div>
              </div>
            </section>
            <section className="card workspace-shell overflow-hidden" data-testid="profile-auth-bindings-panel">
              <ProfileIdentityBindingsSection user={props.user}
                linuxdoEnabled={linuxdoEnabled}
                dingtalkEnabled={dingtalkEnabled}
                oidcEnabled={oidcEnabled}
                oidcProviderName={oidcProviderName}
                wechatEnabled={wechatEnabled}
                wechatOpenEnabled={wechatOpenEnabled}
                wechatMpEnabled={wechatMpEnabled}
                embedded
                compact
                className="section-body" />
            </section>
          </div>
          <div className="space-y-6"
            data-testid="profile-side-column"
            style={sty({ display: (sourceHints.length > 0) ? undefined : 'none' })}>
            {sourceHints.length ? <section className="card workspace-shell overflow-hidden">
              <div className="section-head">
                <div className="card-header-stack">
                  <h3 className="card-title">{t('profile.linkedProfileSources')}</h3>
                  <p className="card-desc">{t('profile.linkedProfileSourcesDescription')}</p>
                </div>
              </div>
              <div className="section-body grid gap-3">
                {sourceHints.map((hint) => (<div className="surface-subcard flex items-start gap-3 px-4 py-3 text-sm surface-muted" key={hint.key}><Icon className="mt-0.5 surface-muted" name="link" size="sm" /><span>{hint.text}</span></div>))}
              </div>
            </section> : null}
          </div>
        </div>
      </div>
    </>
  )
}
