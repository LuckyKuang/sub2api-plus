import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import redeemAPI from '@/api/admin/redeem'
import groupsAPI from '@/api/admin/groups'
import adminPaymentAPI from '@/api/admin/payment'
import { useAppStore } from '@/stores/app'
import { useClipboard } from '@/hooks/useClipboard'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import {
  formatDateTime,
  getBrowserTimeZone,
  parseDateTimeLocalInput,
} from '@/utils/format'
import type {
  RedeemCode,
  RedeemCodeType,
  GroupPlatform,
  SubscriptionType,
  BatchUpdateRedeemCodeFields,
} from '@/types'
import type { SubscriptionPlan } from '@/types/payment'
import type { DataColumn } from '@/components/common/DataTable'
import { DataTable } from '@/components/common/DataTable'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Pagination } from '@/components/common/Pagination'
import { ConfirmDialog, Dialog } from '@/components/common/overlay'
import { Select, type SelectOption, type SelectValue } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { GroupBadge } from '@/components/common/GroupBadge'
import { GroupOptionItem } from '@/components/common/GroupOptionItem'
import { Icon } from '@/components/common/Icon'

interface GroupOption extends SelectOption {
  value: number
  description?: string
  platform: GroupPlatform
  subscriptionType: SubscriptionType
  rate: number
}

type RedeemCodeExpiryOption = 'never' | '1' | '3' | '7' | 'custom'

const asGroupOption = (option: SelectOption | null | undefined) => option as unknown as GroupOption | null
const errorDetail = (error: unknown, fallback: string) => {
  const response = (error as { response?: { data?: { detail?: string } } } | null)?.response
  return response?.data?.detail || fallback
}

export default function RedeemPage() {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)
  const showInfo = useAppStore(state => state.showInfo)
  const { copyToClipboard: clipboardCopy } = useClipboard()
  const browserTimeZone = getBrowserTimeZone()

  const [showGenerateDialog, setShowGenerateDialog] = useState(false)
  const [showResultDialog, setShowResultDialog] = useState(false)
  const [generatedCodes, setGeneratedCodes] = useState<RedeemCode[]>([])
  const [subscriptionGroups, setSubscriptionGroups] = useState<Awaited<ReturnType<typeof groupsAPI.getAll>>>([])

  const [codes, setCodes] = useState<RedeemCode[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [batchUpdating, setBatchUpdating] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [filters, setFilters] = useState({ type: '', status: '' })
  const [pagination, setPagination] = useState({ page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 })
  const [sortState, setSortState] = useState<{ sort_by: string; sort_order: 'asc' | 'desc' }>({ sort_by: 'id', sort_order: 'desc' })
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [copiedAll, setCopiedAll] = useState(false)

  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showDeleteUnusedDialog, setShowDeleteUnusedDialog] = useState(false)
  const [showBatchUpdateDialog, setShowBatchUpdateDialog] = useState(false)
  const [deletingCode, setDeletingCode] = useState<RedeemCode | null>(null)

  const [batchUpdateForm, setBatchUpdateForm] = useState<{
    update_status: boolean
    status: 'unused' | 'disabled'
    update_expires_at: boolean
    expires_mode: 'clear' | 'custom'
    expires_at_local: string
    update_notes: boolean
    notes: string
    update_group_id: boolean
    group_id: number | null
  }>({
    update_status: false,
    status: 'disabled',
    update_expires_at: false,
    expires_mode: 'clear',
    expires_at_local: '',
    update_notes: false,
    notes: '',
    update_group_id: false,
    group_id: null,
  })

  const [orderPlans, setOrderPlans] = useState<SubscriptionPlan[]>([])
  const [generateForm, setGenerateForm] = useState({
    type: 'balance' as RedeemCodeType,
    balance_purpose: 'general' as 'general' | 'group',
    generate_order: false,
    affiliate_principal: '',
    affiliate_currency: 'CNY',
    order_currency: 'CNY',
    order_plan_id: null as number | null,
    value: 10,
    count: 1,
    group_id: null as number | null,
    validity_days: 30,
    group_balance_validity_days: '' as number | string,
    expiry_option: 'never' as RedeemCodeExpiryOption,
    custom_expiry_days: 7,
  })

  // Latest list state, readable synchronously from debounced timers.
  const query = useRef({ search: '', filters, page: 1, pageSize: getPersistedPageSize(), sort_by: 'id', sort_order: 'desc' as 'asc' | 'desc' })
  query.current.search = searchQuery
  query.current.filters = filters
  const abortRef = useRef<AbortController | null>(null)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copiedAllTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadCodes = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const response = await redeemAPI.list(query.current.page, query.current.pageSize, {
        type: (query.current.filters.type || undefined) as RedeemCodeType | undefined,
        status: (query.current.filters.status || undefined) as 'used' | 'expired' | 'unused' | 'disabled' | undefined,
        search: query.current.search || undefined,
        sort_by: query.current.sort_by,
        sort_order: query.current.sort_order,
      }, { signal: controller.signal })
      if (controller.signal.aborted || abortRef.current !== controller) return
      setCodes(response.items)
      setPagination(current => ({ ...current, total: response.total, pages: response.pages ?? current.pages }))
    } catch (error: unknown) {
      const name = (error as { name?: string; code?: string } | null)?.name
      const code = (error as { name?: string; code?: string } | null)?.code
      if (controller.signal.aborted || abortRef.current !== controller || name === 'AbortError' || code === 'ERR_CANCELED') return
      showError(t('admin.redeem.failedToLoad'))
      console.error('Error loading redeem codes:', error)
    } finally {
      if (abortRef.current === controller && !controller.signal.aborted) {
        setLoading(false)
        abortRef.current = null
      }
    }
  }, [showError, t])

  useEffect(() => {
    void loadCodes()
    // Load groups used by subscription/group-balance code generation.
    void (async () => {
      try {
        const groups = await groupsAPI.getAll()
        setSubscriptionGroups(groups)
      } catch (error) {
        console.error('Error loading subscription groups:', error)
      }
    })()
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      if (copiedAllTimer.current) clearTimeout(copiedAllTimer.current)
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!showGenerateDialog) return
    void (async () => {
      try {
        const { data } = await adminPaymentAPI.getPlans()
        setOrderPlans(data || [])
      } catch {
        setOrderPlans([])
      }
    })()
  }, [showGenerateDialog])

  const handleSearch = (value: string) => {
    setSearchQuery(value)
    query.current.search = value
    if (searchTimer.current) clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      query.current.page = 1
      setPagination(current => ({ ...current, page: 1 }))
      void loadCodes()
    }, 300)
  }

  const changeFilter = (key: 'type' | 'status', value: string) => {
    const next = { ...query.current.filters, [key]: value }
    query.current.filters = next
    setFilters(next)
    void loadCodes()
  }

  const handlePageChange = (page: number) => {
    query.current.page = page
    setPagination(current => ({ ...current, page }))
    void loadCodes()
  }
  const handlePageSizeChange = (pageSize: number) => {
    query.current.pageSize = pageSize
    query.current.page = 1
    setPagination(current => ({ ...current, page_size: pageSize, page: 1 }))
    void loadCodes()
  }
  const handleSort = (key: string, order: 'asc' | 'desc') => {
    query.current.sort_by = key
    query.current.sort_order = order
    query.current.page = 1
    setSortState({ sort_by: key, sort_order: order })
    setPagination(current => ({ ...current, page: 1 }))
    void loadCodes()
  }

  const selectedCount = selectedIds.size
  const allVisibleSelected = codes.length > 0 && codes.every(code => selectedIds.has(code.id))
  const toggleSelectRow = (id: number, checked: boolean) => {
    setSelectedIds(current => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }
  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedIds(current => {
      const next = new Set(current)
      for (const code of codes) {
        if (checked) next.add(code.id)
        else next.delete(code.id)
      }
      return next
    })
  }
  const clearSelectedCodes = () => setSelectedIds(new Set())

  const copyToClipboard = async (text: string) => {
    const success = await clipboardCopy(text, t('admin.redeem.copied'))
    if (success) {
      setCopiedCode(text)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopiedCode(null), 2000)
    }
  }

  const subscriptionGroupOptions: GroupOption[] = useMemo(() => subscriptionGroups
    .filter(group => group.subscription_type === 'subscription')
    .map(group => ({
      value: group.id,
      label: group.name,
      description: group.description ?? undefined,
      platform: group.platform,
      subscriptionType: group.subscription_type,
      rate: group.rate_multiplier,
    })), [subscriptionGroups])

  const balanceGroupOptions: GroupOption[] = useMemo(() => subscriptionGroups
    .filter(group => group.subscription_type !== 'subscription' && group.status === 'active')
    .map(group => ({
      value: group.id,
      label: group.name,
      description: group.description ?? undefined,
      platform: group.platform,
      subscriptionType: group.subscription_type,
      rate: group.rate_multiplier,
    })), [subscriptionGroups])

  const batchGroupOptions: SelectOption[] = useMemo(() => [
    { value: null, label: t('admin.redeem.clearGroup') },
    ...subscriptionGroupOptions.map(option => ({ ...option, value: option.value as SelectValue })),
  ], [subscriptionGroupOptions, t])

  const orderPlanOptions = useMemo(() => orderPlans
    .filter(plan => !plan.currency || ['CNY', 'USD'].includes(plan.currency.toUpperCase()))
    .map(plan => ({ value: plan.id, label: `${plan.name} · ${plan.price} ${plan.currency || 'CNY'}` })), [orderPlans])
  const selectedOrderPlan = orderPlans.find(plan => plan.id === Number(generateForm.order_plan_id))

  const typeOptions: SelectOption[] = useMemo(() => [
    { value: 'balance', label: t('admin.redeem.balance') },
    { value: 'concurrency', label: t('admin.redeem.concurrency') },
    { value: 'subscription', label: t('admin.redeem.subscription') },
    { value: 'invitation', label: t('admin.redeem.invitation') },
  ], [t])
  const balancePurposeOptions: SelectOption[] = useMemo(() => [
    { value: 'general', label: t('admin.redeem.balancePurposeGeneral') },
    { value: 'group', label: t('admin.redeem.balancePurposeGroup') },
  ], [t])
  const filterTypeOptions: SelectOption[] = useMemo(() => [
    { value: '', label: t('admin.redeem.allTypes') },
    { value: 'balance', label: t('admin.redeem.balance') },
    { value: 'group_balance', label: t('admin.redeem.types.group_balance') },
    { value: 'concurrency', label: t('admin.redeem.concurrency') },
    { value: 'subscription', label: t('admin.redeem.subscription') },
    { value: 'invitation', label: t('admin.redeem.invitation') },
  ], [t])
  const filterStatusOptions: SelectOption[] = useMemo(() => [
    { value: '', label: t('admin.redeem.allStatus') },
    { value: 'unused', label: t('admin.redeem.unused') },
    { value: 'used', label: t('admin.redeem.used') },
    { value: 'expired', label: t('admin.redeem.status.expired') },
    { value: 'disabled', label: t('admin.redeem.status.disabled') },
  ], [t])
  const batchStatusOptions: SelectOption[] = useMemo(() => [
    { value: 'unused', label: t('admin.redeem.status.unused') },
    { value: 'disabled', label: t('admin.redeem.status.disabled') },
  ], [t])
  const batchExpiryModeOptions: SelectOption[] = useMemo(() => [
    { value: 'clear', label: t('admin.redeem.neverExpires') },
    { value: 'custom', label: t('admin.redeem.customExpiry') },
  ], [t])
  const redeemCodeExpiryOptions: Array<{ value: RedeemCodeExpiryOption; label: string }> = useMemo(() => [
    { value: 'never', label: t('admin.redeem.neverExpires') },
    { value: '1', label: t('admin.redeem.expiryPresetDays', { days: 1 }) },
    { value: '3', label: t('admin.redeem.expiryPresetDays', { days: 3 }) },
    { value: '7', label: t('admin.redeem.expiryPresetDays', { days: 7 }) },
    { value: 'custom', label: t('admin.redeem.customExpiry') },
  ], [t])

  const columns: DataColumn<RedeemCode>[] = useMemo(() => [
    {
      key: 'select',
      label: '',
      renderHeader: () => <input
        data-test="select-all-codes"
        type="checkbox"
        className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
        checked={allVisibleSelected}
        onClick={event => event.stopPropagation()}
        onChange={event => toggleSelectAllVisible(event.target.checked)}
      />,
      render: row => <input
        data-test="select-code"
        type="checkbox"
        className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
        checked={selectedIds.has(row.id)}
        onClick={event => event.stopPropagation()}
        onChange={event => toggleSelectRow(row.id, event.target.checked)}
      />,
    },
    { key: 'code', label: t('admin.redeem.columns.code'), render: row => <div className="flex items-center space-x-2">
      <code className="font-mono text-sm text-gray-900 dark:text-gray-100">{row.code}</code>
      <button
        onClick={() => void copyToClipboard(row.code)}
        className={'flex items-center transition-colors ' + (copiedCode === row.code ? 'text-green-500' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300')}
        title={copiedCode === row.code ? t('admin.redeem.copied') : t('keys.copyToClipboard')}
      >
        {copiedCode !== row.code
          ? <Icon name="copy" size="sm" strokeWidth={2} />
          : <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
          </svg>}
      </button>
    </div> },
    { key: 'type', label: t('admin.redeem.columns.type'), sortable: true, render: row => <span className={'badge ' + (row.type === 'balance' ? 'badge-success' : row.type === 'subscription' ? 'badge-warning' : 'badge-primary')}>
      {t('admin.redeem.types.' + row.type)}
    </span> },
    { key: 'value', label: t('admin.redeem.columns.value'), sortable: true, render: row => <>
      {row.generate_order && <p className="mb-1 text-xs text-primary-600">
        {t('featureExtensions.redeemOrder')} · {row.order_amount} {row.order_currency}
        {row.order_plan_name && <span> · {row.order_plan_name}</span>}
      </p>}
      {row.affiliate_principal && <p className="mb-1 text-xs surface-muted">{t('admin.redeem.affiliatePrincipal')} · {row.affiliate_principal} {row.affiliate_currency}</p>}
      <span className="text-sm font-medium text-gray-900 dark:text-white">
        {row.type === 'balance' && <>${row.value.toFixed(2)}</>}
        {row.type === 'group_balance' && <>
          ${row.value.toFixed(2)}{' '}
          {row.group && <span className="ml-1 text-xs surface-muted">({row.group.name})</span>}
          <span className="ml-1 block text-xs surface-muted">
            {t('admin.redeem.balanceExpiresAt')}: {row.balance_expires_at ? formatDateTime(row.balance_expires_at) : t('admin.redeem.neverExpires')}
          </span>
        </>}
        {row.type === 'subscription' && <>
          {row.validity_days || 30} {t('admin.redeem.days')}{' '}
          {row.group && <span className="ml-1 text-xs surface-muted">({row.group.name})</span>}
        </>}
        {row.type !== 'balance' && row.type !== 'group_balance' && row.type !== 'subscription' && <>{row.value}</>}
      </span>
    </> },
    { key: 'status', label: t('admin.redeem.columns.status'), sortable: true, render: row => <span className={'badge ' + (row.status === 'unused' ? 'badge-success' : row.status === 'used' ? 'badge-gray' : 'badge-danger')}>
      {t('admin.redeem.status.' + row.status)}
    </span> },
    { key: 'used_by', label: t('admin.redeem.columns.usedBy'), render: row => <span className="text-sm surface-muted">
      {row.user?.email || (row.used_by ? t('admin.redeem.userPrefix', { id: row.used_by }) : '-')}
    </span> },
    { key: 'used_at', label: t('admin.redeem.columns.usedAt'), sortable: true, render: row => <span className="text-sm surface-muted">{row.used_at ? formatDateTime(row.used_at) : '-'}</span> },
    { key: 'expires_at', label: t('admin.redeem.columns.expiresAt'), sortable: true, render: row => <span className={'text-sm ' + (row.status === 'expired' ? 'text-red-600 dark:text-red-400' : 'surface-muted')}>
      {row.expires_at ? formatDateTime(row.expires_at) : t('admin.redeem.neverExpires')}
    </span> },
    { key: 'actions', label: t('admin.redeem.columns.actions'), render: row => <div className="table-actions">
      {row.status === 'unused'
        ? <button onClick={() => { setDeletingCode(row); setShowDeleteDialog(true) }} className="table-action table-action-danger">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
          <span className="text-xs">{t('common.delete')}</span>
        </button>
        : <span className="surface-muted">-</span>}
    </div> },
    // selectedIds is the only external state read by the render closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [allVisibleSelected, copiedCode, selectedIds, t])

  const resetGenerateAfterCreate = () => {
    setGenerateForm(previous => ({
      ...previous,
      generate_order: false,
      order_currency: 'CNY',
      order_plan_id: null,
      affiliate_principal: '',
      affiliate_currency: 'CNY',
      group_id: null,
      validity_days: 30,
      group_balance_validity_days: '',
      expiry_option: 'never',
      custom_expiry_days: 7,
    }))
  }

  const updateGenerateType = (value: SelectValue) => {
    const newType = String(value) as RedeemCodeType
    setGenerateForm(previous => {
      const next = { ...previous, type: newType }
      if (newType !== 'balance' && newType !== 'subscription') next.generate_order = false
      if (newType !== 'balance') {
        next.balance_purpose = 'general'
        next.group_id = null
        next.group_balance_validity_days = ''
      }
      next.order_plan_id = null
      if (newType === 'invitation') next.value = 0
      else if (previous.value === 0) next.value = 10
      return next
    })
  }
  const updateBalancePurpose = (value: SelectValue) => {
    const purpose = String(value) as 'general' | 'group'
    setGenerateForm(previous => {
      const next = { ...previous, balance_purpose: purpose }
      if (purpose === 'group') {
        next.generate_order = false
        next.order_currency = 'CNY'
      } else {
        next.group_id = null
        next.group_balance_validity_days = ''
      }
      return next
    })
  }

  const getRedeemCodeExpiresInDays = (): number | null | undefined => {
    if (generateForm.expiry_option === 'never') return undefined
    if (generateForm.expiry_option === 'custom') {
      if (!Number.isFinite(generateForm.custom_expiry_days) || generateForm.custom_expiry_days < 1) return null
      return Math.floor(generateForm.custom_expiry_days)
    }
    return Number(generateForm.expiry_option)
  }

  const handleGenerateCodes = async (event: React.FormEvent) => {
    event.preventDefault()
    if (generateForm.type === 'subscription' && !generateForm.generate_order && !generateForm.group_id) {
      showError(t('admin.redeem.groupRequired'))
      return
    }
    const isGroupBalance = generateForm.type === 'balance' && generateForm.balance_purpose === 'group'
    if (isGroupBalance && !generateForm.group_id) {
      showError(t('admin.redeem.groupBalanceGroupRequired'))
      return
    }
    const groupBalanceValidityDays = isGroupBalance ? Number(generateForm.group_balance_validity_days) : undefined
    if (isGroupBalance && generateForm.group_balance_validity_days !== '' &&
      (!Number.isInteger(groupBalanceValidityDays) || (groupBalanceValidityDays ?? 0) < 1 || (groupBalanceValidityDays ?? 0) > 36500)) {
      showError(t('admin.redeem.groupBalanceValidityInvalid'))
      return
    }
    if (generateForm.generate_order && generateForm.type === 'subscription' && !generateForm.order_plan_id) {
      showError(t('featureExtensions.selectPlan'))
      return
    }
    const principal = generateForm.generate_order ? generateForm.affiliate_principal.trim() : ''
    if (principal && (!/^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(principal) || Number(principal) <= 0)) {
      showError(t('admin.redeem.affiliatePrincipalInvalid'))
      return
    }
    const expiresInDays = getRedeemCodeExpiresInDays()
    if (expiresInDays === null) {
      showError(t('admin.redeem.expiryDaysRequired'))
      return
    }
    const requestType: RedeemCodeType = isGroupBalance ? 'group_balance' : generateForm.type
    const requestGroupID = isGroupBalance
      ? generateForm.group_id
      : generateForm.type === 'subscription' && !generateForm.generate_order
        ? generateForm.group_id
        : undefined
    const requestValidityDays = isGroupBalance
      ? groupBalanceValidityDays
      : generateForm.type === 'subscription' && !generateForm.generate_order
        ? generateForm.validity_days
        : undefined

    setGenerating(true)
    try {
      const result = await redeemAPI.generate(
        generateForm.count,
        requestType,
        generateForm.value,
        requestGroupID,
        requestValidityDays,
        expiresInDays,
        {
          generate_order: isGroupBalance ? false : generateForm.generate_order,
          affiliate_principal: principal ? Number(principal) : undefined,
          affiliate_currency: principal ? generateForm.affiliate_currency : undefined,
          order_currency: generateForm.order_currency,
          order_plan_id: generateForm.order_plan_id == null ? null : Number(generateForm.order_plan_id),
        }
      )
      setShowGenerateDialog(false)
      setGeneratedCodes(result)
      setShowResultDialog(true)
      resetGenerateAfterCreate()
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.redeem.failedToGenerate')))
      console.error('Error generating codes:', error)
    } finally {
      setGenerating(false)
    }
  }

  const handleExportCodes = async () => {
    try {
      const blob = await redeemAPI.exportCodes({
        type: (filters.type || undefined) as RedeemCodeType | undefined,
        status: (filters.status || undefined) as 'used' | 'expired' | 'unused' | 'disabled' | undefined,
        search: searchQuery || undefined,
        sort_by: sortState.sort_by,
        sort_order: sortState.sort_order,
      })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `redeem-codes-${new Date().toISOString().split('T')[0]}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
      showSuccess(t('admin.redeem.codesExported'))
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.redeem.failedToExport')))
      console.error('Error exporting codes:', error)
    }
  }

  const confirmDelete = async () => {
    if (!deletingCode) return
    try {
      await redeemAPI.delete(deletingCode.id)
      showSuccess(t('admin.redeem.codeDeleted'))
      setShowDeleteDialog(false)
      setDeletingCode(null)
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.redeem.failedToDelete')))
      console.error('Error deleting code:', error)
    }
  }

  const confirmDeleteUnused = async () => {
    try {
      const unusedCodesResponse = await redeemAPI.list(1, 1000, { status: 'unused' })
      const unusedCodeIds = unusedCodesResponse.items.map(code => code.id)
      if (unusedCodeIds.length === 0) {
        showInfo(t('admin.redeem.noUnusedCodes'))
        setShowDeleteUnusedDialog(false)
        return
      }
      const result = await redeemAPI.batchDelete(unusedCodeIds)
      showSuccess(t('admin.redeem.codesDeleted', { count: result.deleted }))
      setShowDeleteUnusedDialog(false)
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.redeem.failedToDeleteUnused')))
      console.error('Error deleting unused codes:', error)
    }
  }

  const toDatetimeLocalInputValue = (date: Date) => {
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }

  const openBatchUpdateDialog = () => {
    if (selectedCount === 0) {
      showInfo(t('admin.redeem.selectCodesFirst'))
      return
    }
    setBatchUpdateForm({
      update_status: false,
      status: 'disabled',
      update_expires_at: false,
      expires_mode: 'clear',
      expires_at_local: toDatetimeLocalInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)),
      update_notes: false,
      notes: '',
      update_group_id: false,
      group_id: null,
    })
    setShowBatchUpdateDialog(true)
  }

  const buildBatchUpdateFields = (): BatchUpdateRedeemCodeFields | null => {
    const fields: BatchUpdateRedeemCodeFields = {}
    if (batchUpdateForm.update_status) fields.status = batchUpdateForm.status
    if (batchUpdateForm.update_expires_at) {
      if (batchUpdateForm.expires_mode === 'clear') {
        fields.expires_at = null
      } else {
        const expiresAt = parseDateTimeLocalInput(batchUpdateForm.expires_at_local)
        if (expiresAt === null) {
          showError(t('admin.redeem.expiryDateRequired'))
          return null
        }
        fields.expires_at = new Date(expiresAt * 1000).toISOString()
      }
    }
    if (batchUpdateForm.update_notes) fields.notes = batchUpdateForm.notes
    if (batchUpdateForm.update_group_id) {
      fields.group_id = batchUpdateForm.group_id == null ? null : Number(batchUpdateForm.group_id)
    }
    return Object.keys(fields).length > 0 ? fields : null
  }

  const handleBatchUpdate = async (event: React.FormEvent) => {
    event.preventDefault()
    const ids = Array.from(selectedIds)
    if (ids.length === 0) {
      showInfo(t('admin.redeem.selectCodesFirst'))
      return
    }
    const hasSelectedFields = batchUpdateForm.update_status || batchUpdateForm.update_expires_at || batchUpdateForm.update_notes || batchUpdateForm.update_group_id
    if (!hasSelectedFields) {
      showError(t('admin.redeem.noBatchFieldsSelected'))
      return
    }
    const fields = buildBatchUpdateFields()
    if (!fields) return
    setBatchUpdating(true)
    try {
      const result = await redeemAPI.batchUpdate(ids, fields)
      showSuccess(t('admin.redeem.batchUpdateSuccess', { count: result.updated }))
      setShowBatchUpdateDialog(false)
      clearSelectedCodes()
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.redeem.failedToBatchUpdate')))
      console.error('Error batch updating codes:', error)
    } finally {
      setBatchUpdating(false)
    }
  }

  const generatedCodesText = generatedCodes.map(code => code.code).join('\n')
  const textareaHeight = `${Math.min(Math.max(generatedCodes.length * 24 + 24, 60), 240)}px`

  const copyGeneratedCodes = async () => {
    const success = await clipboardCopy(generatedCodesText, t('admin.redeem.copied'))
    if (success) {
      setCopiedAll(true)
      if (copiedAllTimer.current) clearTimeout(copiedAllTimer.current)
      copiedAllTimer.current = setTimeout(() => setCopiedAll(false), 2000)
    }
  }

  const closeResultDialog = () => {
    setShowResultDialog(false)
    setGeneratedCodes([])
    setCopiedAll(false)
  }

  const downloadGeneratedCodes = () => {
    const blob = new Blob([generatedCodesText], { type: 'text/plain' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `redeem-codes-${new Date().toISOString().split('T')[0]}.txt`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)
  }

  const numInput = (value: number | string, onChange: (next: number | string) => void, options: { integer?: boolean } = {}) => ({
    value: typeof value === 'number' && Number.isNaN(value) ? '' : value,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value
      if (raw === '') { onChange(''); return }
      const parsed = options.integer ? Number.parseInt(raw, 10) : Number(raw)
      onChange(Number.isNaN(parsed) ? raw : parsed)
    },
  })

  return <>
    <TablePageLayout
      actions={<PageHead title={t('admin.redeem.title')} description={t('admin.redeem.description')} />}
      filters={<div className="filter-bar">
        <div className="filter-field filter-field--search">
          <input
            value={searchQuery}
            onChange={event => handleSearch(event.target.value)}
            type="text"
            placeholder={t('admin.redeem.searchCodes')}
            className="input"
          />
        </div>
        <div className="filter-field">
          <Select value={filters.type} options={filterTypeOptions} onChange={value => changeFilter('type', String(value ?? ''))} />
        </div>
        <div className="filter-field">
          <Select value={filters.status} options={filterStatusOptions} onChange={value => changeFilter('status', String(value ?? ''))} />
        </div>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <button onClick={() => void loadCodes()} disabled={loading} className="btn btn-secondary" title={t('common.refresh')}>
            <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => void handleExportCodes()} className="btn btn-secondary">
            {t('admin.redeem.exportCsv')}
          </button>
          <button
            data-test="batch-update-open"
            onClick={openBatchUpdateDialog}
            disabled={selectedCount === 0 || batchUpdating}
            className="btn btn-secondary"
          >
            <Icon name="edit" size="md" className="mr-2" />
            {t('admin.redeem.batchUpdate')}
          </button>
          <button onClick={() => setShowGenerateDialog(true)} className="btn btn-primary">
            {t('admin.redeem.generateCodes')}
          </button>
        </div>
      </div>}
      table={<DataTable
        columns={columns}
        data={codes}
        loading={loading}
        serverSideSort
        defaultSortKey="id"
        defaultSortOrder="desc"
        onSortChange={handleSort}
      />}
      pagination={<>
        {selectedCount > 0 && <div className="bulk-bar-card mb-4 justify-between">
          <span className="text-sm font-medium text-primary-900 dark:text-primary-100">
            {t('admin.redeem.selectedCount', { count: selectedCount })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="text-xs font-medium text-primary-700 hover:text-primary-800 dark:text-primary-300 dark:hover:text-primary-200 surface-control"
              onClick={clearSelectedCodes}
            >
              {t('admin.redeem.clearSelection')}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openBatchUpdateDialog}>
              {t('admin.redeem.batchUpdate')}
            </button>
          </div>
        </div>}
        {pagination.total > 0 && <Pagination
          page={pagination.page}
          total={pagination.total}
          pageSize={pagination.page_size}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
        />}
        {filters.status === 'unused' && <div className="flex justify-end">
          <button onClick={() => setShowDeleteUnusedDialog(true)} className="btn btn-danger">
            {t('admin.redeem.deleteAllUnused')}
          </button>
        </div>}
      </>}
    />

    <ConfirmDialog
      open={showDeleteDialog}
      title={t('admin.redeem.deleteCode')}
      message={t('admin.redeem.deleteCodeConfirm')}
      confirmText={t('common.delete')}
      cancelText={t('common.cancel')}
      danger
      onConfirm={() => void confirmDelete()}
      onClose={() => setShowDeleteDialog(false)}
    />

    <ConfirmDialog
      open={showDeleteUnusedDialog}
      title={t('admin.redeem.deleteAllUnused')}
      message={t('admin.redeem.deleteAllUnusedConfirm')}
      confirmText={t('admin.redeem.deleteAll')}
      cancelText={t('common.cancel')}
      danger
      onConfirm={() => void confirmDeleteUnused()}
      onClose={() => setShowDeleteUnusedDialog(false)}
    />

    <Dialog
      open={showGenerateDialog}
      title={t('admin.redeem.generateCodesTitle')}
      width="narrow"
      closeOnClickOutside
      onClose={() => setShowGenerateDialog(false)}
      footer={<div className="flex justify-end gap-3">
        <button type="button" onClick={() => setShowGenerateDialog(false)} className="btn btn-secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" form="generate-redeem-codes-form" disabled={generating} className="btn btn-primary">
          {generating ? t('admin.redeem.generating') : t('admin.redeem.generate')}
        </button>
      </div>}
    >
      <form id="generate-redeem-codes-form" onSubmit={event => void handleGenerateCodes(event)} className="modal-section">
        <div>
          <label className="input-label">{t('admin.redeem.codeType')}</label>
          <Select value={generateForm.type} options={typeOptions} onChange={updateGenerateType} />
        </div>
        {generateForm.type === 'balance' && <div>
          <label className="input-label">{t('admin.redeem.balancePurpose')}</label>
          <Select value={generateForm.balance_purpose} options={balancePurposeOptions} searchable={false} onChange={updateBalancePurpose} />
          <p className="mt-1 text-xs surface-muted">{t('admin.redeem.balancePurposeHint')}</p>
        </div>}
        {generateForm.type === 'balance' && generateForm.balance_purpose === 'general' && <div>
          <label className="input-label">{t('featureExtensions.generateOrder')}</label>
          <Select
            value={generateForm.generate_order}
            options={[{ value: false, label: t('featureExtensions.noOrder') }, { value: true, label: t('featureExtensions.withOrder') }]}
            onChange={value => setGenerateForm(previous => ({ ...previous, generate_order: Boolean(value) }))}
          />
        </div>}
        {generateForm.type === 'subscription' && <div>
          <label className="input-label">{t('featureExtensions.generateOrder')}</label>
          <Select
            value={generateForm.generate_order}
            options={[{ value: false, label: t('featureExtensions.noOrder') }, { value: true, label: t('featureExtensions.withOrder') }]}
            onChange={value => setGenerateForm(previous => ({ ...previous, generate_order: Boolean(value) }))}
          />
        </div>}
        {generateForm.generate_order && generateForm.type === 'balance' && generateForm.balance_purpose === 'general' && <div>
          <label className="input-label">{t('featureExtensions.orderCurrency')}</label>
          <Select
            value={generateForm.order_currency}
            options={[{ value: 'CNY', label: 'CNY' }, { value: 'USD', label: 'USD' }]}
            onChange={value => setGenerateForm(previous => ({ ...previous, order_currency: String(value ?? 'CNY') }))}
          />
          <p className="mt-1 text-xs surface-muted">{t('featureExtensions.noExchange')}</p>
        </div>}
        {generateForm.generate_order && <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="redeem-affiliate-principal" className="input-label">{t('admin.redeem.affiliatePrincipal')}</label>
            <input id="redeem-affiliate-principal" value={generateForm.affiliate_principal}
              onChange={event => setGenerateForm(previous => ({ ...previous, affiliate_principal: event.target.value }))}
              className="input" inputMode="decimal" />
            <p className="mt-1 text-xs surface-muted">{t('admin.redeem.affiliatePrincipalHint')}</p>
          </div>
          <div>
            <label className="input-label">{t('admin.redeem.affiliatePrincipalCurrency')}</label>
            <Select value={generateForm.affiliate_currency} options={[{ value: 'CNY', label: 'CNY' }, { value: 'USD', label: 'USD' }]}
              searchable={false} onChange={value => setGenerateForm(previous => ({ ...previous, affiliate_currency: String(value ?? 'CNY') }))} />
          </div>
        </div>}
        {generateForm.type === 'balance' && generateForm.balance_purpose === 'group' && <>
          <div>
            <label className="input-label">{t('admin.redeem.groupBalanceGroup')}</label>
            <Select
              value={generateForm.group_id}
              options={balanceGroupOptions}
              placeholder={t('admin.redeem.groupBalanceGroupPlaceholder')}
              onChange={value => setGenerateForm(previous => ({ ...previous, group_id: value === null || value === undefined ? null : Number(value) }))}
              renderSelected={option => {
                const group = asGroupOption(option)
                return group
                  ? <GroupBadge name={group.label} platform={group.platform} subscriptionType={group.subscriptionType} rateMultiplier={group.rate} />
                  : <span className="surface-muted">{t('admin.redeem.groupBalanceGroupPlaceholder')}</span>
              }}
              renderOption={(option, selected) => {
                const group = asGroupOption(option)
                return group ? <GroupOptionItem name={group.label} platform={group.platform} subscriptionType={group.subscriptionType}
                  rateMultiplier={group.rate} description={group.description} selected={selected} /> : null
              }}
            />
          </div>
          <div>
            <label className="input-label">{t('admin.redeem.groupBalanceValidity')}</label>
            <input
              value={generateForm.group_balance_validity_days}
              onChange={event => setGenerateForm(previous => ({ ...previous, group_balance_validity_days: event.target.value }))}
              type="number"
              min="1"
              max="36500"
              className="input"
              placeholder={t('admin.redeem.groupBalancePermanentPlaceholder')}
            />
            <p className="mt-1 text-xs surface-muted">{t('admin.redeem.groupBalanceValidityHint')}</p>
          </div>
        </>}
        {generateForm.generate_order && generateForm.type === 'subscription' && <div>
          <label className="input-label">{t('featureExtensions.orderPlan')}</label>
          <Select
            value={generateForm.order_plan_id}
            options={orderPlanOptions}
            searchable={false}
            placeholder={t('featureExtensions.selectPlan')}
            onChange={value => setGenerateForm(previous => ({ ...previous, order_plan_id: value === null || value === undefined ? null : Number(value) }))}
          />
          {selectedOrderPlan && <p className="mt-1 text-xs surface-muted">
            {t('featureExtensions.planSnapshot', { name: selectedOrderPlan.name, price: selectedOrderPlan.price, currency: selectedOrderPlan.currency || 'CNY' })}
          </p>}
        </div>}
        {generateForm.type !== 'subscription' && generateForm.type !== 'invitation' && <div>
          <label className="input-label">
            {generateForm.type === 'balance' ? t('admin.redeem.amount') : t('admin.redeem.columns.value')}
          </label>
          <input
            {...numInput(generateForm.value, value => setGenerateForm(previous => ({ ...previous, value: value === '' ? 0 : Number(value) })))}
            type="number"
            step={generateForm.type === 'balance' ? '0.01' : '1'}
            min={generateForm.type === 'balance' ? '0.01' : '1'}
            required
            className="input"
          />
        </div>}
        {generateForm.type === 'invitation' && <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
          <p className="text-sm text-blue-700 dark:text-blue-300">
            {t('admin.redeem.invitationHint')}
          </p>
        </div>}
        {generateForm.type === 'subscription' && !generateForm.generate_order && <>
          <div>
            <label className="input-label">{t('admin.redeem.selectGroup')}</label>
            <Select
              value={generateForm.group_id}
              options={subscriptionGroupOptions}
              placeholder={t('admin.redeem.selectGroupPlaceholder')}
              onChange={value => setGenerateForm(previous => ({ ...previous, group_id: value === null || value === undefined ? null : Number(value) }))}
              renderSelected={option => {
                const group = asGroupOption(option)
                return group
                  ? <GroupBadge name={group.label} platform={group.platform} subscriptionType={group.subscriptionType} rateMultiplier={group.rate} />
                  : <span className="surface-muted">{t('admin.redeem.selectGroupPlaceholder')}</span>
              }}
              renderOption={(option, selected) => {
                const group = asGroupOption(option)
                return group ? <GroupOptionItem name={group.label} platform={group.platform} subscriptionType={group.subscriptionType}
                  rateMultiplier={group.rate} description={group.description} selected={selected} /> : null
              }}
            />
          </div>
          <div>
            <label className="input-label">{t('admin.redeem.validityDays')}</label>
            <input
              {...numInput(generateForm.validity_days, value => setGenerateForm(previous => ({ ...previous, validity_days: value === '' ? 0 : Number(value) })))}
              type="number"
              min="1"
              max="36500"
              required
              className="input"
            />
          </div>
        </>}
        <div>
          <label className="input-label">{t('admin.redeem.codeExpiry')}</label>
          <div className="flex flex-wrap gap-2">
            {redeemCodeExpiryOptions.map(option => <button
              key={option.value}
              type="button"
              onClick={() => setGenerateForm(previous => ({ ...previous, expiry_option: option.value }))}
              className={'flex-1 whitespace-nowrap rounded-lg border px-3 py-2 text-sm transition-colors ' + (
                generateForm.expiry_option === option.value
                  ? 'border-primary-500 bg-primary-50/[0.15] text-primary-700 dark:border-primary-400 dark:bg-primary-900/20 dark:text-primary-300'
                  : 'border-[var(--surface-edge)] text-gray-700 hover:surface-hover dark:text-gray-300 dark:hover:surface-hover'
              )}
            >
              {option.label}
            </button>)}
          </div>
          {generateForm.expiry_option === 'custom' && <input
            {...numInput(generateForm.custom_expiry_days, value => setGenerateForm(previous => ({ ...previous, custom_expiry_days: value === '' ? 0 : Number(value) })))}
            type="number"
            min="1"
            max="3650"
            required
            className="input mt-2"
            placeholder={t('admin.redeem.customExpiryDays')}
          />}
        </div>
        <div>
          <label className="input-label">{t('admin.redeem.count')}</label>
          <input
            {...numInput(generateForm.count, value => setGenerateForm(previous => ({ ...previous, count: value === '' ? 0 : Number(value) })))}
            type="number"
            min="1"
            max="100"
            required
            className="input"
          />
        </div>
      </form>
    </Dialog>

    <Dialog
      open={showBatchUpdateDialog}
      title={t('admin.redeem.batchUpdateTitle')}
      closeOnClickOutside
      onClose={() => setShowBatchUpdateDialog(false)}
      footer={<div className="flex justify-end gap-3">
        <button type="button" onClick={() => setShowBatchUpdateDialog(false)} className="btn btn-secondary">
          {t('common.cancel')}
        </button>
        <button
          data-test="batch-update-submit"
          type="submit"
          form="batch-update-redeem-codes-form"
          disabled={batchUpdating}
          className="btn btn-primary"
        >
          {batchUpdating ? t('common.submitting') : t('admin.redeem.batchUpdate')}
        </button>
      </div>}
    >
      <p className="mb-4 text-sm surface-muted">
        {t('admin.redeem.selectedCount', { count: selectedCount })}
      </p>
      <form id="batch-update-redeem-codes-form" data-test="batch-update-form" className="modal-section" onSubmit={event => void handleBatchUpdate(event)}>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              data-test="batch-field-status"
              checked={batchUpdateForm.update_status}
              onChange={event => setBatchUpdateForm(previous => ({ ...previous, update_status: event.target.checked }))}
              type="checkbox"
              className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {t('admin.redeem.batchFields.status')}
          </label>
          {batchUpdateForm.update_status && <Select
            data-test="batch-status-select"
            value={batchUpdateForm.status}
            options={batchStatusOptions}
            onChange={value => setBatchUpdateForm(previous => ({ ...previous, status: String(value) as 'unused' | 'disabled' }))}
          />}
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              checked={batchUpdateForm.update_expires_at}
              onChange={event => setBatchUpdateForm(previous => ({ ...previous, update_expires_at: event.target.checked }))}
              type="checkbox"
              className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {t('admin.redeem.batchFields.expiresAt')}
          </label>
          {batchUpdateForm.update_expires_at && <>
            <Select value={batchUpdateForm.expires_mode} options={batchExpiryModeOptions}
              onChange={value => setBatchUpdateForm(previous => ({ ...previous, expires_mode: String(value) as 'clear' | 'custom' }))} />
            {batchUpdateForm.expires_mode === 'custom' && <>
              <DateTimePicker
                aria-label={t('admin.redeem.batchFields.expiresAt')}
                value={batchUpdateForm.expires_at_local}
                onChange={value => setBatchUpdateForm(previous => ({ ...previous, expires_at_local: value }))}
                type="datetime-local"
                className="input"
              />
              <p className="input-hint">
                {t('admin.redeem.localTimeZoneHint', { timezone: browserTimeZone })}
              </p>
            </>}
          </>}
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              data-test="batch-field-notes"
              checked={batchUpdateForm.update_notes}
              onChange={event => setBatchUpdateForm(previous => ({ ...previous, update_notes: event.target.checked }))}
              type="checkbox"
              className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {t('admin.redeem.batchFields.notes')}
          </label>
          {batchUpdateForm.update_notes && <textarea
            data-test="batch-notes-input"
            value={batchUpdateForm.notes}
            onChange={event => setBatchUpdateForm(previous => ({ ...previous, notes: event.target.value }))}
            rows={3}
            className="input"
            placeholder={t('admin.redeem.batchNotesPlaceholder')}
          />}
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium surface-muted">
            <input
              checked={batchUpdateForm.update_group_id}
              onChange={event => setBatchUpdateForm(previous => ({ ...previous, update_group_id: event.target.checked }))}
              type="checkbox"
              className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
            />
            {t('admin.redeem.batchFields.group')}
          </label>
          {batchUpdateForm.update_group_id && <Select
            value={batchUpdateForm.group_id}
            options={batchGroupOptions}
            placeholder={t('admin.redeem.selectGroupPlaceholder')}
            onChange={value => setBatchUpdateForm(previous => ({ ...previous, group_id: value === null || value === undefined ? null : Number(value) }))}
          />}
        </div>
      </form>
    </Dialog>

    <Dialog
      open={showResultDialog}
      title={t('admin.redeem.generatedSuccessfully')}
      closeOnClickOutside
      onClose={closeResultDialog}
      footer={<div className="flex justify-end gap-2">
        <button
          onClick={() => void copyGeneratedCodes()}
          className={'btn flex items-center gap-2 transition-all ' + (copiedAll ? 'btn-success' : 'btn-secondary')}
        >
          {!copiedAll
            ? <Icon name="copy" size="sm" strokeWidth={2} />
            : <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
            </svg>}
          {copiedAll ? t('admin.redeem.copied') : t('admin.redeem.copyAll')}
        </button>
        <button onClick={downloadGeneratedCodes} className="btn btn-primary flex items-center gap-2">
          <Icon name="download" size="sm" strokeWidth={2} />
          {t('admin.redeem.download')}
        </button>
      </div>}
    >
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-100/[0.15] dark:bg-green-900/30">
          <Icon name="check" size="md" className="text-green-600 dark:text-green-400" />
        </div>
        <p className="text-sm surface-muted">{t('admin.redeem.codesCreated', { count: generatedCodes.length })}</p>
      </div>
      <div className="relative">
        <textarea
          readOnly
          value={generatedCodesText}
          style={{ height: textareaHeight }}
          className="w-full resize-none surface-subcard p-3 font-mono text-sm text-gray-800 focus:outline-hidden dark:text-gray-200"
        />
      </div>
    </Dialog>
  </>
}
