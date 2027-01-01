import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import promoAPI from '@/api/admin/promo'
import { useAppStore } from '@/stores/app'
import { useClipboard } from '@/hooks/useClipboard'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { formatDateTime, formatDateTimeLocalInput } from '@/utils/format'
import type { PromoCode, PromoCodeUsage } from '@/types'
import type { DataColumn } from '@/components/common/DataTable'
import { DataTable } from '@/components/common/DataTable'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Pagination } from '@/components/common/Pagination'
import { ConfirmDialog, Dialog } from '@/components/common/overlay'
import { Select, type SelectOption } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Icon } from '@/components/common/Icon'
import { ActionMenu } from '@/components/common/ActionMenu'

const errorDetail = (error: unknown, fallback: string) => {
  const response = (error as { response?: { data?: { detail?: string } } } | null)?.response
  return response?.data?.detail || fallback
}

export default function PromoCodesPage() {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)
  const { copyToClipboard: clipboardCopy } = useClipboard()

  const [codes, setCodes] = useState<PromoCode[]>([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [filters, setFilters] = useState({ status: '' })
  const [pagination, setPagination] = useState({ page: 1, page_size: getPersistedPageSize(), total: 0 })

  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showUsagesDialog, setShowUsagesDialog] = useState(false)
  const [editingCode, setEditingCode] = useState<PromoCode | null>(null)
  const [deletingCode, setDeletingCode] = useState<PromoCode | null>(null)

  const [usages, setUsages] = useState<PromoCodeUsage[]>([])
  const [usagesLoading, setUsagesLoading] = useState(false)
  const [currentViewingCode, setCurrentViewingCode] = useState<PromoCode | null>(null)
  const [usagesPage, setUsagesPage] = useState(1)
  const [usagesPageSize, setUsagesPageSize] = useState(20)
  const [usagesTotal, setUsagesTotal] = useState(0)

  const [createForm, setCreateForm] = useState({ code: '', bonus_amount: 1, max_uses: 0, expires_at_str: '', notes: '' })
  const [editForm, setEditForm] = useState<{ code: string; bonus_amount: number; max_uses: number; status: 'active' | 'disabled'; expires_at_str: string; notes: string }>({
    code: '', bonus_amount: 0, max_uses: 0, status: 'active', expires_at_str: '', notes: '',
  })

  const query = useRef({ search: '', filters, page: 1, pageSize: getPersistedPageSize(), sort_by: 'created_at', sort_order: 'desc' as 'asc' | 'desc' })
  query.current.search = searchQuery
  query.current.filters = filters
  const abortRef = useRef<AbortController | null>(null)
  const creatingRef = useRef(false)
  const updatingRef = useRef(false)
  const deletingRef = useRef(false)
  const usageGeneration = useRef(0)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadCodes = useCallback(async () => {
    abortRef.current?.abort()
    const currentController = new AbortController()
    abortRef.current = currentController
    setLoading(true)
    try {
      const response = await promoAPI.list(query.current.page, query.current.pageSize, {
        status: query.current.filters.status || undefined,
        search: query.current.search || undefined,
        sort_by: query.current.sort_by,
        sort_order: query.current.sort_order,
      }, { signal: currentController.signal })
      if (currentController.signal.aborted || abortRef.current !== currentController) return
      setCodes(response.items)
      setPagination(current => ({ ...current, total: response.total }))
    } catch (error: unknown) {
      const name = (error as { name?: string; code?: string } | null)?.name
      const code = (error as { name?: string; code?: string } | null)?.code
      if (currentController.signal.aborted || abortRef.current !== currentController || name === 'AbortError' || code === 'ERR_CANCELED') return
      showError(t('admin.promo.failedToLoad'))
      console.error('Error loading promo codes:', error)
    } finally {
      if (abortRef.current === currentController) {
        setLoading(false)
        abortRef.current = null
      }
    }
  }, [showError, t])

  useEffect(() => {
    void loadCodes()
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      abortRef.current?.abort()
      usageGeneration.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  const handleStatusFilter = (value: string) => {
    const next = { ...query.current.filters, status: value }
    query.current.filters = next
    query.current.page = 1
    setFilters(next)
    setPagination(current => ({ ...current, page: 1 }))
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
    setPagination(current => ({ ...current, page: 1 }))
    void loadCodes()
  }

  const filterStatusOptions: SelectOption[] = useMemo(() => [
    { value: '', label: t('admin.promo.allStatus') },
    { value: 'active', label: t('admin.promo.statusActive') },
    { value: 'disabled', label: t('admin.promo.statusDisabled') },
  ], [t])
  const statusOptions: SelectOption[] = useMemo(() => [
    { value: 'active', label: t('admin.promo.statusActive') },
    { value: 'disabled', label: t('admin.promo.statusDisabled') },
  ], [t])

  const getStatusClass = (status: string, row: PromoCode) => {
    if (row.expires_at && new Date(row.expires_at) < new Date()) return 'badge-danger'
    if (row.max_uses > 0 && row.used_count >= row.max_uses) return 'badge-gray'
    return status === 'active' ? 'badge-success' : 'badge-gray'
  }
  const getStatusLabel = (status: string, row: PromoCode) => {
    if (row.expires_at && new Date(row.expires_at) < new Date()) return t('admin.promo.statusExpired')
    if (row.max_uses > 0 && row.used_count >= row.max_uses) return t('admin.promo.statusMaxUsed')
    return status === 'active' ? t('admin.promo.statusActive') : t('admin.promo.statusDisabled')
  }

  const copyToClipboard = async (text: string) => {
    const success = await clipboardCopy(text, t('admin.promo.copied'))
    if (success) {
      setCopiedCode(text)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopiedCode(null), 2000)
    }
  }

  const resetCreateForm = () => {
    setCreateForm({ code: '', bonus_amount: 1, max_uses: 0, expires_at_str: '', notes: '' })
  }

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    try {
      await promoAPI.create({
        code: createForm.code || undefined,
        bonus_amount: createForm.bonus_amount,
        max_uses: createForm.max_uses,
        expires_at: createForm.expires_at_str ? Math.floor(new Date(createForm.expires_at_str).getTime() / 1000) : undefined,
        notes: createForm.notes || undefined,
      })
      showSuccess(t('admin.promo.codeCreated'))
      setShowCreateDialog(false)
      resetCreateForm()
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.promo.failedToCreate')))
    } finally {
      creatingRef.current = false
      setCreating(false)
    }
  }

  const handleEdit = (code: PromoCode) => {
    setEditingCode(code)
    setEditForm({
      code: code.code,
      bonus_amount: code.bonus_amount,
      max_uses: code.max_uses,
      status: code.status,
      expires_at_str: code.expires_at ? formatDateTimeLocalInput(Math.floor(new Date(code.expires_at).getTime() / 1000)) : '',
      notes: code.notes || '',
    })
    setShowEditDialog(true)
  }
  const closeEditDialog = () => {
    setShowEditDialog(false)
    setEditingCode(null)
  }

  const handleUpdate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editingCode || updatingRef.current) return
    updatingRef.current = true
    setUpdating(true)
    try {
      await promoAPI.update(editingCode.id, {
        code: editForm.code,
        bonus_amount: editForm.bonus_amount,
        max_uses: editForm.max_uses,
        status: editForm.status,
        expires_at: editForm.expires_at_str ? Math.floor(new Date(editForm.expires_at_str).getTime() / 1000) : 0,
        notes: editForm.notes,
      })
      showSuccess(t('admin.promo.codeUpdated'))
      closeEditDialog()
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.promo.failedToUpdate')))
    } finally {
      updatingRef.current = false
      setUpdating(false)
    }
  }

  const copyRegisterLink = async (code: PromoCode) => {
    const baseUrl = window.location.origin
    const registerLink = `${baseUrl}/register?promo=${encodeURIComponent(code.code)}`
    try {
      await navigator.clipboard.writeText(registerLink)
      showSuccess(t('admin.promo.registerLinkCopied'))
    } catch {
      const textArea = document.createElement('textarea')
      textArea.value = registerLink
      document.body.appendChild(textArea)
      textArea.select()
      document.execCommand('copy')
      document.body.removeChild(textArea)
      showSuccess(t('admin.promo.registerLinkCopied'))
    }
  }

  const handleDelete = (code: PromoCode) => {
    setDeletingCode(code)
    setShowDeleteDialog(true)
  }
  const confirmDelete = async () => {
    if (!deletingCode || deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    try {
      await promoAPI.delete(deletingCode.id)
      showSuccess(t('admin.promo.codeDeleted'))
      setShowDeleteDialog(false)
      setDeletingCode(null)
      void loadCodes()
    } catch (error: unknown) {
      showError(errorDetail(error, t('admin.promo.failedToDelete')))
    } finally {
      deletingRef.current = false
      setDeleting(false)
    }
  }

  const loadUsages = async (codeId: number, page: number, pageSize: number) => {
    const generation = ++usageGeneration.current
    setUsagesLoading(true)
    setUsages([])
    try {
      const response = await promoAPI.getUsages(codeId, page, pageSize)
      if (usageGeneration.current !== generation) return
      setUsages(response.items)
      setUsagesTotal(response.total)
    } catch (error: unknown) {
      if (usageGeneration.current !== generation) return
      showError(errorDetail(error, t('admin.promo.failedToLoadUsages')))
    } finally {
      if (usageGeneration.current === generation) setUsagesLoading(false)
    }
  }

  const closeUsagesDialog = () => {
    usageGeneration.current += 1
    setUsagesLoading(false)
    setShowUsagesDialog(false)
  }

  const handleViewUsages = async (code: PromoCode) => {
    setCurrentViewingCode(code)
    setShowUsagesDialog(true)
    setUsagesPage(1)
    await loadUsages(code.id, 1, usagesPageSize)
  }
  const handleUsagesPageChange = (page: number) => {
    setUsagesPage(page)
    if (currentViewingCode) void loadUsages(currentViewingCode.id, page, usagesPageSize)
  }
  const handleUsagesPageSizeChange = (size: number) => {
    setUsagesPageSize(size)
    setUsagesPage(1)
    if (currentViewingCode) void loadUsages(currentViewingCode.id, 1, size)
  }

  const columns: DataColumn<PromoCode>[] = useMemo(() => [
    { key: 'code', label: t('admin.promo.columns.code'), render: row => <div className="flex items-center space-x-2">
      <code className="font-mono text-sm text-gray-900 dark:text-gray-100">{row.code}</code>
      <button
        onClick={() => void copyToClipboard(row.code)}
        className={'flex items-center transition-colors ' + (copiedCode === row.code ? 'text-green-500' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300')}
        title={copiedCode === row.code ? t('admin.promo.copied') : t('keys.copyToClipboard')}
      >
        {copiedCode !== row.code
          ? <Icon name="copy" size="sm" strokeWidth={2} />
          : <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
          </svg>}
      </button>
    </div> },
    { key: 'bonus_amount', label: t('admin.promo.columns.bonusAmount'), sortable: true, render: row => <span className="text-sm font-medium text-gray-900 dark:text-white">
      ${row.bonus_amount.toFixed(2)}
    </span> },
    { key: 'usage', label: t('admin.promo.columns.usage'), render: row => <span className="text-sm surface-muted">
      {row.used_count} / {row.max_uses === 0 ? '∞' : row.max_uses}
    </span> },
    { key: 'status', label: t('admin.promo.columns.status'), sortable: true, render: row => <span className={'badge ' + getStatusClass(row.status, row)}>
      {getStatusLabel(row.status, row)}
    </span> },
    { key: 'expires_at', label: t('admin.promo.columns.expiresAt'), sortable: true, render: row => <span className="text-sm surface-muted">
      {row.expires_at ? formatDateTime(row.expires_at) : t('admin.promo.neverExpires')}
    </span> },
    { key: 'created_at', label: t('admin.promo.columns.createdAt'), sortable: true, render: row => <span className="text-sm surface-muted">
      {formatDateTime(row.created_at)}
    </span> },
    { key: 'actions', label: t('admin.promo.columns.actions'), render: row => <div className="table-actions">
      <button onClick={() => void copyRegisterLink(row)} className="table-action" title={t('admin.promo.copyRegisterLink')}>
        <Icon name="link" size="sm" />
      </button>
      <button onClick={() => handleEdit(row)} className="table-action table-action-neutral" title={t('common.edit')}>
        <Icon name="edit" size="sm" />
      </button>
      <ActionMenu
        label={t('common.more')}
        items={[
          { key: 'usages', label: t('admin.promo.viewUsages'), icon: <Icon name="eye" size="sm" /> },
          { key: 'delete', label: t('common.delete'), icon: <Icon name="trash" size="sm" />, tone: 'danger' },
        ]}
        onSelect={key => {
          if (key === 'usages') void handleViewUsages(row)
          else if (key === 'delete') handleDelete(row)
        }}
      />
    </div> },
    // copiedCode is the only external value read by the cell closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [copiedCode, t])

  const numInput = (value: number, onChange: (next: number) => void) => ({
    value,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const parsed = Number(event.target.value)
      onChange(event.target.value === '' ? 0 : Number.isNaN(parsed) ? 0 : parsed)
    },
  })

  return <>
    <TablePageLayout
      actions={<PageHead title={t('admin.promo.title')} description={t('admin.promo.description')} />}
      filters={<div className="filter-bar">
        <div className="filter-field filter-field--search">
          <span className="input-label">{t('common.search')}</span>
          <input
            value={searchQuery}
            onChange={event => handleSearch(event.target.value)}
            type="text"
            placeholder={t('admin.promo.searchCodes')}
            className="input"
          />
        </div>
        <div className="filter-field">
          <span className="input-label">{t('common.status')}</span>
          <Select value={filters.status} options={filterStatusOptions} onChange={value => handleStatusFilter(String(value ?? ''))} />
        </div>
        <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          <button onClick={() => void loadCodes()} disabled={loading} className="btn btn-secondary" title={t('common.refresh')}>
            <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => setShowCreateDialog(true)} className="btn btn-primary shrink-0 whitespace-nowrap">
            <Icon name="plus" size="md" className="mr-1" />
            {t('admin.promo.createCode')}
          </button>
        </div>
      </div>}
      table={<DataTable
        columns={columns}
        data={codes}
        loading={loading}
        serverSideSort
        defaultSortKey="created_at"
        defaultSortOrder="desc"
        onSortChange={handleSort}
      />}
      pagination={pagination.total > 0 ? <Pagination
        page={pagination.page}
        total={pagination.total}
        pageSize={pagination.page_size}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
      /> : undefined}
    />

    <Dialog
      open={showCreateDialog}
      title={t('admin.promo.createCode')}
      width="normal"
      onClose={() => setShowCreateDialog(false)}
      footer={<div className="flex justify-end gap-3">
        <button type="button" onClick={() => setShowCreateDialog(false)} className="btn btn-secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" form="create-promo-form" disabled={creating} className="btn btn-primary">
          {creating ? t('common.creating') : t('common.create')}
        </button>
      </div>}
    >
      <form id="create-promo-form" onSubmit={event => void handleCreate(event)} className="modal-section">
        <div>
          <label className="input-label">
            {t('admin.promo.code')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('admin.promo.autoGenerate')})</span>
          </label>
          <input
            value={createForm.code}
            onChange={event => setCreateForm(previous => ({ ...previous, code: event.target.value }))}
            type="text"
            className="input font-mono uppercase"
            placeholder={t('admin.promo.codePlaceholder')}
          />
        </div>
        <div>
          <label className="input-label">{t('admin.promo.bonusAmount')}</label>
          <input
            {...numInput(createForm.bonus_amount, value => setCreateForm(previous => ({ ...previous, bonus_amount: value })))}
            type="number"
            step="0.01"
            min="0"
            required
            className="input"
          />
        </div>
        <div>
          <label className="input-label">
            {t('admin.promo.maxUses')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('admin.promo.zeroUnlimited')})</span>
          </label>
          <input
            {...numInput(createForm.max_uses, value => setCreateForm(previous => ({ ...previous, max_uses: value })))}
            type="number"
            min="0"
            className="input"
          />
        </div>
        <div>
          <label className="input-label">
            {t('admin.promo.expiresAt')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('common.optional')})</span>
          </label>
          <DateTimePicker
            aria-label={t('admin.promo.expiresAt')}
            value={createForm.expires_at_str}
            onChange={value => setCreateForm(previous => ({ ...previous, expires_at_str: value }))}
            type="datetime-local"
            className="input"
          />
        </div>
        <div>
          <label className="input-label">
            {t('admin.promo.notes')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('common.optional')})</span>
          </label>
          <textarea
            value={createForm.notes}
            onChange={event => setCreateForm(previous => ({ ...previous, notes: event.target.value }))}
            rows={2}
            className="input"
            placeholder={t('admin.promo.notesPlaceholder')}
          />
        </div>
      </form>
    </Dialog>

    <Dialog
      open={showEditDialog}
      title={t('admin.promo.editCode')}
      width="normal"
      onClose={closeEditDialog}
      footer={<div className="flex justify-end gap-3">
        <button type="button" onClick={closeEditDialog} className="btn btn-secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" form="edit-promo-form" disabled={updating} className="btn btn-primary">
          {updating ? t('common.saving') : t('common.save')}
        </button>
      </div>}
    >
      <form id="edit-promo-form" onSubmit={event => void handleUpdate(event)} className="modal-section">
        <div>
          <label className="input-label">{t('admin.promo.code')}</label>
          <input
            value={editForm.code}
            onChange={event => setEditForm(previous => ({ ...previous, code: event.target.value }))}
            type="text"
            className="input font-mono uppercase"
          />
        </div>
        <div>
          <label className="input-label">{t('admin.promo.bonusAmount')}</label>
          <input
            {...numInput(editForm.bonus_amount, value => setEditForm(previous => ({ ...previous, bonus_amount: value })))}
            type="number"
            step="0.01"
            min="0"
            required
            className="input"
          />
        </div>
        <div>
          <label className="input-label">
            {t('admin.promo.maxUses')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('admin.promo.zeroUnlimited')})</span>
          </label>
          <input
            {...numInput(editForm.max_uses, value => setEditForm(previous => ({ ...previous, max_uses: value })))}
            type="number"
            min="0"
            className="input"
          />
        </div>
        <div>
          <label className="input-label">{t('admin.promo.status')}</label>
          <Select value={editForm.status} options={statusOptions} onChange={value => setEditForm(previous => ({ ...previous, status: String(value) as 'active' | 'disabled' }))} />
        </div>
        <div>
          <label className="input-label">
            {t('admin.promo.expiresAt')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('common.optional')})</span>
          </label>
          <DateTimePicker
            aria-label={t('admin.promo.expiresAt')}
            value={editForm.expires_at_str}
            onChange={value => setEditForm(previous => ({ ...previous, expires_at_str: value }))}
            type="datetime-local"
            className="input"
          />
        </div>
        <div>
          <label className="input-label">
            {t('admin.promo.notes')}
            <span className="ml-1 text-xs font-normal surface-muted">({t('common.optional')})</span>
          </label>
          <textarea
            value={editForm.notes}
            onChange={event => setEditForm(previous => ({ ...previous, notes: event.target.value }))}
            rows={2}
            className="input"
          />
        </div>
      </form>
    </Dialog>

    <Dialog
      open={showUsagesDialog}
      title={t('admin.promo.usageRecords')}
      width="wide"
      onClose={closeUsagesDialog}
      footer={<div className="flex justify-end">
        <button type="button" onClick={closeUsagesDialog} className="btn btn-secondary">
          {t('common.close')}
        </button>
      </div>}
    >
      {usagesLoading
        ? <div className="flex items-center justify-center py-8">
          <Icon name="refresh" size="lg" className="animate-spin text-gray-400" />
        </div>
        : usages.length === 0
          ? <div className="py-8 text-center surface-muted">
            {t('admin.promo.noUsages')}
          </div>
          : <div className="space-y-3">
            {usages.map(usage => <div key={usage.id} className="flex items-center justify-between surface-subcard p-3">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100/[0.15] dark:bg-green-900/30">
                  <Icon name="user" size="sm" className="text-green-600 dark:text-green-400" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {usage.user?.email || t('admin.promo.userPrefix', { id: usage.user_id })}
                  </p>
                  <p className="text-xs surface-muted">
                    {formatDateTime(usage.used_at)}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="text-sm font-medium text-green-600 dark:text-green-400">
                  +${usage.bonus_amount.toFixed(2)}
                </span>
              </div>
            </div>)}
            {usagesTotal > usagesPageSize && <div className="mt-4">
              <Pagination
                page={usagesPage}
                total={usagesTotal}
                pageSize={usagesPageSize}
                onPageChange={handleUsagesPageChange}
                onPageSizeChange={handleUsagesPageSizeChange}
              />
            </div>}
          </div>}
    </Dialog>

    <ConfirmDialog
      open={showDeleteDialog}
      title={t('admin.promo.deleteCode')}
      message={t('admin.promo.deleteCodeConfirm')}
      confirmText={t('common.delete')}
      cancelText={t('common.cancel')}
      danger
      loading={deleting}
      onConfirm={() => void confirmDelete()}
      onClose={() => setShowDeleteDialog(false)}
    />
  </>
}
