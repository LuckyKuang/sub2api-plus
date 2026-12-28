import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { announcementsAPI, type ReadStatus } from './api'
import { formatDateTime } from '@/utils/format'
import { getPersistedPageSize } from '@/composables/usePersistedPageSize'
import type { DataColumn } from '@/components/common/DataTable'
import { DataTable } from '@/components/common/DataTable'
import { Pagination } from '@/components/common/Pagination'
import { Dialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'

/** Port of Vue components/admin/announcements/AnnouncementReadStatusDialog.vue. */
export default function AnnouncementReadStatusDialog({ show, announcementId, onClose }: {
  show: boolean
  announcementId: number | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)

  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [pagination, setPagination] = useState({ page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 })
  const [items, setItems] = useState<ReadStatus[]>([])

  const queryRef = useRef({ page: 1, pageSize: getPersistedPageSize(), search: '', sort_by: 'email', sort_order: 'asc' as 'asc' | 'desc' })
  const currentController = useRef<AbortController | null>(null)
  const searchTimer = useRef<number | null>(null)

  const resetDialogState = useCallback(() => {
    setLoading(false)
    setSearch('')
    setItems([])
    setPagination(current => ({ ...current, page: 1, total: 0, pages: 0 }))
    queryRef.current = { page: 1, pageSize: queryRef.current.pageSize, search: '', sort_by: 'email', sort_order: 'asc' }
  }, [])

  const cancelPendingLoad = useCallback((resetState = false) => {
    if (searchTimer.current) {
      window.clearTimeout(searchTimer.current)
      searchTimer.current = null
    }
    currentController.current?.abort()
    currentController.current = null
    if (resetState) resetDialogState()
  }, [resetDialogState])

  const load = useCallback(async () => {
    if (!show || !announcementId) return
    currentController.current?.abort()
    const requestController = new AbortController()
    currentController.current = requestController
    const { signal } = requestController
    const { page, pageSize, search: keyword, sort_by, sort_order } = queryRef.current
    try {
      setLoading(true)
      const res = await announcementsAPI.readStatus(announcementId, page, pageSize, {
        search: keyword,
        sort_by,
        sort_order,
      }, signal)
      if (signal.aborted || currentController.current !== requestController) return
      setItems(res.items)
      setPagination(current => ({
        ...current,
        total: res.total,
        pages: res.pages,
        page: res.page,
        page_size: res.page_size,
      }))
      queryRef.current = { ...queryRef.current, page: res.page, pageSize: res.page_size }
    } catch (error: unknown) {
      const name = (error as { name?: string; code?: string } | null)?.name
      const code = (error as { name?: string; code?: string } | null)?.code
      if (signal.aborted || currentController.current !== requestController || name === 'AbortError' || code === 'ERR_CANCELED') return
      console.error('Failed to load read status:', error)
      showError((error as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t('admin.announcements.failedToLoadReadStatus'))
    } finally {
      if (currentController.current === requestController) {
        setLoading(false)
        currentController.current = null
      }
    }
  }, [announcementId, show, showError, t])

  useEffect(() => {
    if (!show) {
      cancelPendingLoad(true)
      return
    }
    queryRef.current.page = 1
    setPagination(current => ({ ...current, page: 1 }))
    void load()
    // Reload only when the dialog opens or its announcement changes (Vue watchers).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, announcementId])

  useEffect(() => () => cancelPendingLoad(), [cancelPendingLoad])

  const handlePageChange = (page: number) => {
    queryRef.current.page = page
    setPagination(current => ({ ...current, page }))
    void load()
  }
  const handlePageSizeChange = (pageSize: number) => {
    queryRef.current.pageSize = pageSize
    queryRef.current.page = 1
    setPagination(current => ({ ...current, page_size: pageSize, page: 1 }))
    void load()
  }
  const handleSort = (key: string, order: 'asc' | 'desc') => {
    queryRef.current.sort_by = key
    queryRef.current.sort_order = order
    queryRef.current.page = 1
    setPagination(current => ({ ...current, page: 1 }))
    void load()
  }
  const handleSearch = (value: string) => {
    setSearch(value)
    queryRef.current.search = value
    if (searchTimer.current) window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => {
      queryRef.current.page = 1
      setPagination(current => ({ ...current, page: 1 }))
      void load()
    }, 300)
  }
  const handleClose = () => {
    cancelPendingLoad(true)
    onClose()
  }

  const columns: DataColumn<ReadStatus>[] = useMemo(() => [
    { key: 'email', label: t('common.email'), sortable: true, render: row => <span className="font-medium text-gray-900 dark:text-white">{row.email}</span> },
    { key: 'username', label: t('admin.users.columns.username'), sortable: true },
    { key: 'balance', label: t('common.balance'), sortable: true, render: row => <span className="font-medium text-gray-900 dark:text-white">${Number(row.balance ?? 0).toFixed(2)}</span> },
    { key: 'eligible', label: t('admin.announcements.eligible'), render: row => <span className={'badge ' + (row.eligible ? 'badge-success' : 'badge-gray')}>
      {row.eligible ? t('admin.announcements.eligible') : t('common.no')}
    </span> },
    { key: 'read_at', label: t('admin.announcements.readAt'), render: row => <span className="text-sm surface-muted">
      {row.read_at ? formatDateTime(row.read_at) : t('admin.announcements.unread')}
    </span> },
  ], [t])

  return <Dialog
    open={show}
    title={t('admin.announcements.readStatus')}
    width="extra-wide"
    onClose={handleClose}
    footer={<div className="flex justify-end">
      <button type="button" className="btn btn-secondary" onClick={handleClose}>{t('common.close')}</button>
    </div>}
  >
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <input
            value={search}
            onChange={event => handleSearch(event.target.value)}
            type="text"
            className="input"
            placeholder={t('admin.announcements.searchUsers')}
          />
        </div>
        <button onClick={() => void load()} disabled={loading} className="btn btn-secondary" title={t('common.refresh')}>
          <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <DataTable
        columns={columns}
        data={items}
        loading={loading}
        serverSideSort
        defaultSortKey="email"
        defaultSortOrder="asc"
        onSortChange={handleSort}
      />

      {pagination.total > 0 && <Pagination
        page={pagination.page}
        total={pagination.total}
        pageSize={pagination.page_size}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
      />}
    </div>
  </Dialog>
}
