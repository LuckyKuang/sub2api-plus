import { useEffect, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Select, type SelectOption } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext, beginSupportTransition, clearSupportExit, endSupportTransition, requestSupportExit } from '@/utils/adminSupportContext'
import { accountSelectionDestination, parseAdminSupportTargetId } from '@/utils/adminSupport'
import './AdminSupportUserSelector.css'

interface AccountOption extends SelectOption {
  value: number
  label: string
  email: string
  username: string
  role: 'admin' | 'user'
  status: 'active' | 'disabled'
}

const optionInitial = (option?: Partial<AccountOption> | null): string => (option?.username || option?.email || '?').slice(0, 1).toUpperCase()

export function AdminSupportUserSelector({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const actor = useAuthStore(state => state.user)
  const accounts = useAdminSupportViewStore(state => state.accounts)
  const accountsLoading = useAdminSupportViewStore(state => state.accountsLoading)
  const accountsError = useAdminSupportViewStore(state => state.accountsError)
  const supportTarget = useAdminSupportViewStore(state => state.target)

  const actorUserId = actor?.id ?? 0
  const selectorEmptyText = accountsLoading ? t('common.loading') : accountsError ? t('admin.support.selectorLoadFailed') : t('admin.support.selectorEmpty')
  const selectedUserId = parseAdminSupportTargetId(pathname.match(/^\/admin\/support\/users\/([^/]+)/)?.[1]) ?? actorUserId

  const accountOptions = useMemo<AccountOption[]>(() => {
    const options = new Map<number, AccountOption>()
    const add = (user: { id: number; email: string; username?: string; role: 'admin' | 'user'; status: 'active' | 'disabled' }) => {
      const username = user.username?.trim() ?? ''
      options.set(user.id, { value: user.id, label: username || user.email, description: `${user.email} #${user.id}`, email: user.email, username, role: user.role, status: user.status })
    }
    if (actor) add(actor)
    for (const account of accounts) add(account)
    if (supportTarget) add(supportTarget)
    return [...options.values()].sort((a, b) => {
      if (a.value === actorUserId) return -1
      if (b.value === actorUserId) return 1
      return a.label.localeCompare(b.label)
    })
  }, [actor, accounts, supportTarget, actorUserId])

  async function selectAccount(value: string | number | boolean | null): Promise<void> {
    const targetUserId = Number(value)
    if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0 || actorUserId <= 0) return
    const destination = accountSelectionDestination(pathname, actorUserId, targetUserId)
    if (!destination || destination === pathname) return
    // Keep the previous support context until the guard resolves the new route so
    // the old page cannot turn writable mid-flight. The transition lock blocks its
    // controls; returning to self marks the one-shot guard exception instead of
    // clearing the context early.
    const returningToSelf = targetUserId === actorUserId && adminSupportContext.value !== null
    beginSupportTransition()
    try {
      if (returningToSelf) requestSupportExit()
      await navigate(destination)
    } finally {
      if (returningToSelf) clearSupportExit()
      endSupportTransition()
    }
  }

  useEffect(() => { void useAdminSupportViewStore.getState().loadAccounts().catch(() => undefined) }, [])

  return <Select value={selectedUserId} options={accountOptions} valueKey="value" labelKey="label" searchable
    searchPlaceholder={t('admin.support.selectorSearch')} emptyText={selectorEmptyText} ariaLabel={t('admin.support.selectorLabel')}
    className={'admin-support-selector' + (collapsed ? ' admin-support-selector-collapsed' : '')}
    onChange={value => void selectAccount(value)}
    renderSelected={option => {
      const item = option as AccountOption | null
      return <span className="flex min-w-0 items-center gap-2">
        <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-primary-100/[0.15] text-xs font-semibold text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">{optionInitial(item)}</span>
        {!collapsed && <span className="min-w-0 text-left">
          <span className="block truncate text-xs font-semibold text-gray-800 dark:text-gray-100">{item?.label ?? t('admin.support.selectorLabel')}</span>
          <span className="block truncate text-[10px] surface-muted">{selectedUserId === actorUserId ? t('admin.support.selfAccount') : t('admin.support.readOnlyTarget')} · #{selectedUserId}</span>
        </span>}
      </span>
    }}
    renderOption={(option, selected) => {
      const item = option as AccountOption
      return <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md surface-inset text-xs font-semibold surface-muted">{optionInitial(item)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium">{item.label}</span>
            {item.value === actorUserId && <span className="rounded bg-primary-50/[0.15] px-1.5 py-0.5 text-[10px] text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{t('admin.support.self')}</span>}
          </span>
          <span className="block truncate text-xs surface-muted">{item.email} · #{item.value}</span>
        </span>
        {selected && <Icon name="check" size="sm" className="text-primary-500" />}
      </div>
    }} />
}
