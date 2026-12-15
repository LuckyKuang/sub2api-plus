/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/UserBalanceHistoryModal.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI, type BalanceHistoryItem } from '@/api/admin'
import { formatDateTime } from '@/utils/format'
import type { AdminUser } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { Pagination } from '@/components/common/Pagination'

interface Props { show: boolean; user: AdminUser | null; hideActions?: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserBalanceHistoryModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()

    const history = ref<BalanceHistoryItem[]>([])
    const loading = ref(false)
    const currentPage = ref(1)
    const total = ref(0)
    const totalRecharged = ref(0)
    const pageSize = 15
    const typeFilter = ref('')

    const totalPages = computed(() => Math.ceil(total.value / pageSize) || 1)

    // Type filter options
    const typeOptions = computed(() => [
      { value: '', label: t('admin.users.allTypes') },
      { value: 'balance', label: t('admin.users.typeBalance') },
      { value: 'affiliate_balance', label: t('admin.users.typeAffiliateBalance') },
      { value: 'admin_balance', label: t('admin.users.typeAdminBalance') },
      { value: 'concurrency', label: t('admin.users.typeConcurrency') },
      { value: 'admin_concurrency', label: t('admin.users.typeAdminConcurrency') },
      { value: 'subscription', label: t('admin.users.typeSubscription') }
    ])

    // Watch modal open
    watch(() => props.show, (v) => {
      if (v && props.user) {
        typeFilter.value = ''
        loadHistory(1)
      }
    })

    const loadHistory = async (page: number) => {
      if (!props.user) return
      loading.value = true
      currentPage.value = page
      try {
        const res = await adminAPI.users.getUserBalanceHistory(
          props.user.id,
          page,
          pageSize,
          typeFilter.value || undefined
        )
        history.value = res.items || []
        total.value = res.total || 0
        totalRecharged.value = res.total_recharged || 0
      } catch (error) {
        console.error('Failed to load balance history:', error)
      } finally {
        loading.value = false
      }
    }

    // Helper: check if admin type
    const isAdminType = (type: string) => type === 'admin_balance' || type === 'admin_concurrency'

    // Helper: check if balance type (includes admin_balance)
    const isBalanceType = (type: string) => type === 'balance' || type === 'admin_balance' || type === 'affiliate_balance'

    // Helper: check if subscription type
    const isSubscriptionType = (type: string) => type === 'subscription'

    // Icon name based on type
    const getIconName = (item: BalanceHistoryItem) => {
      if (isBalanceType(item.type)) return 'dollar'
      if (isSubscriptionType(item.type)) return 'badge'
      return 'bolt' // concurrency
    }

    // Icon background color
    const getIconBg = (item: BalanceHistoryItem) => {
      if (isBalanceType(item.type)) {
        return item.value >= 0
          ? 'bg-emerald-100/[0.15] dark:bg-emerald-900/30'
          : 'bg-red-100/[0.15] dark:bg-red-900/30'
      }
      if (isSubscriptionType(item.type)) return 'bg-purple-100/[0.15] dark:bg-purple-900/30'
      return item.value >= 0
        ? 'bg-blue-100/[0.15] dark:bg-blue-900/30'
        : 'bg-orange-100/[0.15] dark:bg-orange-900/30'
    }

    // Icon text color
    const getIconColor = (item: BalanceHistoryItem) => {
      if (isBalanceType(item.type)) {
        return item.value >= 0
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-red-600 dark:text-red-400'
      }
      if (isSubscriptionType(item.type)) return 'text-purple-600 dark:text-purple-400'
      return item.value >= 0
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-orange-600 dark:text-orange-400'
    }

    // Value text color
    const getValueColor = (item: BalanceHistoryItem) => {
      if (isBalanceType(item.type)) {
        return item.value >= 0
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-red-600 dark:text-red-400'
      }
      if (isSubscriptionType(item.type)) return 'text-purple-600 dark:text-purple-400'
      return item.value >= 0
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-orange-600 dark:text-orange-400'
    }

    // Item title
    const getItemTitle = (item: BalanceHistoryItem) => {
      switch (item.type) {
        case 'balance':
          return t('redeem.balanceAddedRedeem')
        case 'affiliate_balance':
          return t('redeem.balanceAddedAffiliate')
        case 'admin_balance':
          return item.value >= 0 ? t('redeem.balanceAddedAdmin') : t('redeem.balanceDeductedAdmin')
        case 'concurrency':
          return t('redeem.concurrencyAddedRedeem')
        case 'admin_concurrency':
          return item.value >= 0 ? t('redeem.concurrencyAddedAdmin') : t('redeem.concurrencyReducedAdmin')
        case 'subscription':
          return t('redeem.subscriptionAssigned')
        default:
          return t('common.unknown')
      }
    }

    // Format display value
    const formatValue = (item: BalanceHistoryItem) => {
      if (isBalanceType(item.type)) {
        const sign = item.value >= 0 ? '+' : ''
        return `${sign}$${item.value.toFixed(2)}`
      }
      if (isSubscriptionType(item.type)) {
        const days = item.validity_days || Math.round(item.value)
        const groupName = item.group?.name || ''
        return groupName ? `${days}d - ${groupName}` : `${days}d`
      }
      // concurrency types
      const sign = item.value >= 0 ? '+' : ''
      return `${sign}${item.value}`
    }

    return { t, loadHistory, emit, getIconBg, getIconName, getIconColor, getItemTitle, getValueColor, formatValue, isAdminType, pageSize, totalRecharged, typeOptions, typeFilter, loading, history, total, currentPage, totalPages }
  }, props)
  const { t, loadHistory, emit, getIconBg, getIconName, getIconColor, getItemTitle, getValueColor, formatValue, isAdminType, pageSize, totalRecharged, typeOptions, typeFilter, loading, history, total, currentPage, totalPages } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.balanceHistoryTitle')}
              width="wide"
              closeOnClickOutside={true}
              zIndex={40}
              onClose={($event: any) => $emit('close')}>
              {props.user ? <div className="space-y-4">
                  <div className="rounded-lg surface-inset p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
                        <span className="text-lg font-medium text-primary-700 dark:text-primary-300">{props.user.email.charAt(0).toUpperCase()}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-medium text-gray-900 dark:text-white">{props.user.email}</p>
                          {props.user.deleted_at ? <span className="flex-shrink-0 inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-rose-100/[0.15] text-rose-600 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/20 dark:text-rose-400 dark:ring-rose-500/30">{t('admin.usage.userDeletedBadge')}</span> : null}
                          {props.user.username ? <span className="flex-shrink-0 rounded bg-primary-50/[0.15] px-1.5 py-0.5 text-xs text-primary-600 dark:bg-primary-900/20 dark:text-primary-400">{props.user.username}</span> : null}
                        </div>
                        <p className="text-xs surface-muted">{t('admin.users.createdAt')}{": "}{formatDateTime(props.user.created_at)}</p>
                      </div>
                      <div className="flex-shrink-0 text-right">
                        <p className="text-xs surface-muted">{t('admin.users.currentBalance')}</p>
                        <p className="text-xl font-bold text-gray-900 dark:text-white">{" $"}{props.user.balance?.toFixed(2) || '0.00'}</p>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-[var(--surface-edge)] pt-2.5">
                      <p className="min-w-0 flex-1 truncate text-xs surface-muted" title={props.user.notes || ''}>
                        {props.user.notes ? <Fragment>{t('admin.users.notes')}{": "}{props.user.notes}</Fragment> : <Fragment>{" "}</Fragment>}
                      </p>
                      <p className="ml-4 flex-shrink-0 text-xs surface-muted">
                        {t('admin.users.totalRecharged')}
                        {": "}
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">${totalRecharged.value.toFixed(2)}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Select className="w-56"
                      options={typeOptions.value}
                      value={typeFilter.value}
                      onChange={(v: any) => { typeFilter.value = v; loadHistory(1) }} />
                    {!props.hideActions ? <button className="flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm transition-colors hover:surface-hover surface-control surface-muted"
                        onClick={($event: any) => emit('deposit')}>
                        <Icon className="text-emerald-500" name="plus" size="sm" strokeWidth={2} />
                        {" "}
                        {t('admin.users.deposit')}
                      </button> : null}
                    {!props.hideActions ? <button className="flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm transition-colors hover:surface-hover surface-control surface-muted"
                        onClick={($event: any) => emit('withdraw')}>
                        <svg className="h-4 w-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 12H4"></path></svg>
                        {" "}
                        {t('admin.users.withdraw')}
                      </button> : null}
                  </div>
                  {loading.value ? <div className="flex justify-center py-8">
                      <svg className="h-8 w-8 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    </div> : history.value.length === 0 ? <div className="py-8 text-center"><p className="text-sm surface-muted">{t('admin.users.noBalanceHistory')}</p></div> : <div className="max-h-[28rem] space-y-3 overflow-y-auto">
                      {vFor(history.value, (item) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4" key={item.id}>
                          <div className="flex items-start justify-between">
                            <div className="flex items-start gap-3">
                              <div className={cls([
                        'flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg',
                        getIconBg(item)
                      ])}><Icon className={cls(getIconColor(item))} name={getIconName(item)} size="sm" /></div>
                              <div>
                                <p className="text-sm font-medium text-gray-900 dark:text-white">{getItemTitle(item)}</p>
                                {item.notes ? <p className="mt-0.5 text-xs surface-muted" title={item.notes}>{item.notes.length > 60 ? item.notes.substring(0, 55) + '...' : item.notes}</p> : null}
                                <p className="mt-0.5 text-xs surface-muted">{formatDateTime(item.used_at || item.created_at)}</p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className={cls(['text-sm font-semibold', getValueColor(item)])}>{formatValue(item)}</p>
                              {isAdminType(item.type) ? <p className="text-xs surface-muted">{t('redeem.adminAdjustment')}</p> : <p className="font-mono text-xs surface-muted">{item.code.slice(0, 8)}{"... "}</p>}
                            </div>
                          </div>
                        </div>))}
                    </div>}
                  {totalPages.value > 1 ? <Pagination embedded
                      total={total.value}
                      page={currentPage.value}
                      pageSize={pageSize}
                      showPageSizeSelector={false}
                      disabled={loading.value}
                      onPageChange={loadHistory} /> : null}
                </div> : null}
            </BaseDialog>
    </>
  )
}
