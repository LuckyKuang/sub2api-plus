import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { getPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { formatDateTime, formatDateTimeLocalInput, parseDateTimeLocalInput } from '@/utils/format'
import type { AdminGroup, Announcement, AnnouncementTargeting } from '@/types'
import type { DataColumn } from '@/components/common/DataTable'
import { DataTable } from '@/components/common/DataTable'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { PageHead } from '@/components/layout/PageHead'
import { Pagination } from '@/components/common/Pagination'
import { ConfirmDialog, Dialog } from '@/components/common/overlay'
import { Select, type SelectOption } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { EmptyState } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { ActionMenu } from '@/components/common/ActionMenu'
import { announcementsAPI, groupsAPI, type JsonObject } from './api'
import AnnouncementTargetingEditor from './AnnouncementTargetingEditor'
import AnnouncementReadStatusDialog from './AnnouncementReadStatusDialog'
import { AnnouncementPopup } from '@/components/common/AnnouncementPopup'

const errorDetail = (error: unknown, fallback: string) => {
  const response = (error as { response?: { data?: { detail?: string } } } | null)?.response
  return response?.data?.detail || fallback
}

export default function AnnouncementsPage() {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const showSuccess = useAppStore(state => state.showSuccess)

  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loading, setLoading] = useState(false)
  const [filters, setFilters] = useState({ status: '' })
  const [searchQuery, setSearchQuery] = useState('')
  const [pagination, setPagination] = useState({ page: 1, page_size: getPersistedPageSize(), total: 0, pages: 0 })

  const [showEditDialog, setShowEditDialog] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null)
  const [form, setForm] = useState<{
    title: string
    content: string
    status: Announcement['status']
    notify_mode: Announcement['notify_mode']
    starts_at_str: string
    ends_at_str: string
    targeting: AnnouncementTargeting
  }>({
    title: '',
    content: '',
    status: 'draft',
    notify_mode: 'silent',
    starts_at_str: '',
    ends_at_str: '',
    targeting: { any_of: [] },
  })
  const [subscriptionGroups, setSubscriptionGroups] = useState<AdminGroup[]>([])

  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [deletingAnnouncement, setDeletingAnnouncement] = useState<Announcement | null>(null)
  const [showReadStatusDialog, setShowReadStatusDialog] = useState(false)
  const [readStatusAnnouncementId, setReadStatusAnnouncementId] = useState<number | null>(null)
  const [previewAnnouncement, setPreviewAnnouncement] = useState<Announcement | null>(null)

  const query = useRef({ page: 1, pageSize: getPersistedPageSize(), status: '', search: '', sort_by: 'created_at', sort_order: 'desc' as 'asc' | 'desc' })
  query.current.status = filters.status
  query.current.search = searchQuery
  const currentController = useRef<AbortController | null>(null)
  const searchTimer = useRef<number | null>(null)

  const loadAnnouncements = useCallback(async () => {
    currentController.current?.abort()
    const requestController = new AbortController()
    currentController.current = requestController
    const { signal } = requestController
    try {
      setLoading(true)
      const res = await announcementsAPI.list(query.current.page, query.current.pageSize, {
        status: query.current.status || undefined,
        search: query.current.search || undefined,
        sort_by: query.current.sort_by,
        sort_order: query.current.sort_order,
      }, signal)
      if (signal.aborted || currentController.current !== requestController) return
      setAnnouncements(res.items as unknown as Announcement[])
      query.current.page = res.page
      query.current.pageSize = res.page_size
      setPagination(current => ({
        ...current,
        total: res.total,
        pages: res.pages,
        page: res.page,
        page_size: res.page_size,
      }))
    } catch (error: unknown) {
      const name = (error as { name?: string; code?: string } | null)?.name
      const code = (error as { name?: string; code?: string } | null)?.code
      if (signal.aborted || currentController.current !== requestController || name === 'AbortError' || code === 'ERR_CANCELED') return
      console.error('Error loading announcements:', error)
      showError(errorDetail(error, t('admin.announcements.failedToLoad')))
    } finally {
      if (currentController.current === requestController) {
        setLoading(false)
        currentController.current = null
      }
    }
  }, [showError, t])

  const loadSubscriptionGroups = useCallback(async () => {
    try {
      const all = await groupsAPI.getAll()
      setSubscriptionGroups((all || []).filter(group => group.subscription_type === 'subscription') as unknown as AdminGroup[])
    } catch (error: unknown) {
      console.error('Error loading groups:', error)
    }
  }, [])

  useEffect(() => {
    void (async () => {
      await loadSubscriptionGroups()
      await loadAnnouncements()
    })()
    return () => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current)
      currentController.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handlePageChange = (page: number) => {
    query.current.page = page
    setPagination(current => ({ ...current, page }))
    void loadAnnouncements()
  }
  const handlePageSizeChange = (pageSize: number) => {
    query.current.pageSize = pageSize
    query.current.page = 1
    setPagination(current => ({ ...current, page_size: pageSize, page: 1 }))
    void loadAnnouncements()
  }
  const handleStatusChange = (value: string) => {
    const next = { ...filters, status: value }
    query.current.status = value
    setFilters(next)
    query.current.page = 1
    setPagination(current => ({ ...current, page: 1 }))
    void loadAnnouncements()
  }
  const handleSort = (key: string, order: 'asc' | 'desc') => {
    query.current.sort_by = key
    query.current.sort_order = order
    query.current.page = 1
    setPagination(current => ({ ...current, page: 1 }))
    void loadAnnouncements()
  }
  const handleSearch = (value: string) => {
    setSearchQuery(value)
    query.current.search = value
    if (searchTimer.current) window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => {
      query.current.page = 1
      setPagination(current => ({ ...current, page: 1 }))
      void loadAnnouncements()
    }, 300)
  }

  const resetForm = () => {
    setForm({
      title: '',
      content: '',
      status: 'draft',
      notify_mode: 'silent',
      starts_at_str: '',
      ends_at_str: '',
      targeting: { any_of: [] },
    })
  }
  const fillFormFromAnnouncement = (announcement: Announcement) => {
    setForm({
      title: announcement.title,
      content: announcement.content,
      status: announcement.status,
      notify_mode: announcement.notify_mode || 'silent',
      starts_at_str: announcement.starts_at ? formatDateTimeLocalInput(Math.floor(new Date(announcement.starts_at).getTime() / 1000)) : '',
      ends_at_str: announcement.ends_at ? formatDateTimeLocalInput(Math.floor(new Date(announcement.ends_at).getTime() / 1000)) : '',
      targeting: announcement.targeting ?? { any_of: [] },
    })
  }
  const openCreateDialog = () => {
    setEditingAnnouncement(null)
    resetForm()
    setShowEditDialog(true)
  }
  const openEditDialog = (row: Announcement) => {
    setEditingAnnouncement(row)
    fillFormFromAnnouncement(row)
    setShowEditDialog(true)
  }
  const closeEdit = () => {
    setShowEditDialog(false)
    setEditingAnnouncement(null)
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    const anyOf = form.targeting?.any_of ?? []
    if (anyOf.length > 50) {
      showError(t('admin.announcements.failedToCreate'))
      return
    }
    for (const group of anyOf) {
      if ((group?.all_of ?? []).length > 50) {
        showError(t('admin.announcements.failedToCreate'))
        return
      }
    }
    setSaving(true)
    try {
      if (!editingAnnouncement) {
        const startsAt = parseDateTimeLocalInput(form.starts_at_str)
        const endsAt = parseDateTimeLocalInput(form.ends_at_str)
        const payload = {
          title: form.title,
          content: form.content,
          status: form.status,
          notify_mode: form.notify_mode,
          targeting: form.targeting,
          starts_at: startsAt ?? undefined,
          ends_at: endsAt ?? undefined,
        }
        await announcementsAPI.create(payload as unknown as JsonObject)
        showSuccess(t('common.success'))
        setShowEditDialog(false)
        await loadAnnouncements()
        return
      }
      const original = editingAnnouncement
      const payload: JsonObject = {}
      if (form.title !== original.title) payload.title = form.title
      if (form.content !== original.content) payload.content = form.content
      if (form.status !== original.status) payload.status = form.status
      if (form.notify_mode !== (original.notify_mode || 'silent')) payload.notify_mode = form.notify_mode
      const originalStarts = original.starts_at ? Math.floor(new Date(original.starts_at).getTime() / 1000) : null
      const originalEnds = original.ends_at ? Math.floor(new Date(original.ends_at).getTime() / 1000) : null
      const newStarts = parseDateTimeLocalInput(form.starts_at_str)
      const newEnds = parseDateTimeLocalInput(form.ends_at_str)
      if (newStarts !== originalStarts) payload.starts_at = newStarts === null ? 0 : newStarts
      if (newEnds !== originalEnds) payload.ends_at = newEnds === null ? 0 : newEnds
      if (JSON.stringify(form.targeting ?? {}) !== JSON.stringify(original.targeting ?? {})) payload.targeting = form.targeting
      await announcementsAPI.update(original.id, payload)
      showSuccess(t('common.success'))
      setShowEditDialog(false)
      setEditingAnnouncement(null)
      await loadAnnouncements()
    } catch (error: unknown) {
      console.error('Failed to save announcement:', error)
      showError(errorDetail(error, editingAnnouncement ? t('admin.announcements.failedToUpdate') : t('admin.announcements.failedToCreate')))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = (row: Announcement) => {
    setDeletingAnnouncement(row)
    setShowDeleteDialog(true)
  }
  const confirmDelete = async () => {
    if (!deletingAnnouncement) return
    try {
      await announcementsAPI.delete(deletingAnnouncement.id)
      showSuccess(t('common.success'))
      setShowDeleteDialog(false)
      setDeletingAnnouncement(null)
      await loadAnnouncements()
    } catch (error: unknown) {
      console.error('Failed to delete announcement:', error)
      showError(errorDetail(error, t('admin.announcements.failedToDelete')))
    }
  }
  const openPreview = (row: Announcement) => setPreviewAnnouncement(row)
  const openReadStatus = (row: Announcement) => {
    setReadStatusAnnouncementId(row.id)
    setShowReadStatusDialog(true)
  }

  const statusFilterOptions: SelectOption[] = [
    { value: '', label: t('admin.announcements.allStatus') },
    { value: 'draft', label: t('admin.announcements.statusLabels.draft') },
    { value: 'active', label: t('admin.announcements.statusLabels.active') },
    { value: 'archived', label: t('admin.announcements.statusLabels.archived') },
  ]
  const statusOptions: SelectOption[] = [
    { value: 'draft', label: t('admin.announcements.statusLabels.draft') },
    { value: 'active', label: t('admin.announcements.statusLabels.active') },
    { value: 'archived', label: t('admin.announcements.statusLabels.archived') },
  ]
  const notifyModeOptions: SelectOption[] = [
    { value: 'silent', label: t('admin.announcements.notifyModeLabels.silent') },
    { value: 'popup', label: t('admin.announcements.notifyModeLabels.popup') },
  ]

  const statusLabel = (status: string) => {
    if (status === 'draft') return t('admin.announcements.statusLabels.draft')
    if (status === 'active') return t('admin.announcements.statusLabels.active')
    if (status === 'archived') return t('admin.announcements.statusLabels.archived')
    return status
  }
  const targetingSummary = (targeting: AnnouncementTargeting | undefined) => {
    const anyOf = targeting?.any_of ?? []
    if (!anyOf || anyOf.length === 0) return t('admin.announcements.targetingSummaryAll')
    return t('admin.announcements.targetingSummaryCustom', { groups: anyOf.length })
  }

  const columns: DataColumn<Announcement>[] = [
    { key: 'title', label: t('admin.announcements.columns.title'), sortable: true, render: row => <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span className="truncate font-medium text-gray-900 dark:text-white">{row.title}</span>
      </div>
      <div className="mt-1 flex items-center gap-2 text-xs surface-muted">
        <span>#{row.id}</span>
        <span className="text-gray-300 dark:text-dark-700">·</span>
        <span>{formatDateTime(row.created_at)}</span>
      </div>
    </div> },
    { key: 'status', label: t('admin.announcements.columns.status'), sortable: true, render: row => <span className={'badge ' + (row.status === 'active' ? 'badge-success' : row.status === 'draft' ? 'badge-gray' : 'badge-warning')}>
      {statusLabel(row.status)}
    </span> },
    { key: 'notify_mode', label: t('admin.announcements.columns.notifyMode'), sortable: true, render: row => <span className={'badge ' + (row.notify_mode === 'popup' ? 'badge-warning' : 'badge-gray')}>
      {row.notify_mode === 'popup' ? t('admin.announcements.notifyModeLabels.popup') : t('admin.announcements.notifyModeLabels.silent')}
    </span> },
    { key: 'targeting', label: t('admin.announcements.columns.targeting'), render: row => <span className="text-sm surface-muted">
      {targetingSummary(row.targeting)}
    </span> },
    { key: 'timeRange', label: t('admin.announcements.columns.timeRange'), render: row => <div className="text-sm surface-muted">
      <div>
        <span className="font-medium">{t('admin.announcements.form.startsAt')}:</span>
        <span className="ml-1">{row.starts_at ? formatDateTime(row.starts_at) : t('admin.announcements.timeImmediate')}</span>
      </div>
      <div className="mt-0.5">
        <span className="font-medium">{t('admin.announcements.form.endsAt')}:</span>
        <span className="ml-1">{row.ends_at ? formatDateTime(row.ends_at) : t('admin.announcements.timeNever')}</span>
      </div>
    </div> },
    { key: 'created_at', label: t('admin.announcements.columns.createdAt'), sortable: true, render: row => <span className="text-sm surface-muted">{formatDateTime(row.created_at)}</span> },
    { key: 'actions', label: t('admin.announcements.columns.actions'), render: row => <div className="table-actions">
      <button onClick={() => openPreview(row)} className="table-action" title={t('admin.announcements.preview')}>
        <Icon name="eye" size="sm" />
      </button>
      <button onClick={() => openEditDialog(row)} className="table-action table-action-neutral" title={t('common.edit')}>
        <Icon name="edit" size="sm" />
      </button>
      <ActionMenu
        label={t('common.more')}
        items={[
          { key: 'readStatus', label: t('admin.announcements.readStatus'), icon: <Icon name="chartBar" size="sm" /> },
          { key: 'delete', label: t('common.delete'), icon: <Icon name="trash" size="sm" />, tone: 'danger' },
        ]}
        onSelect={key => {
          if (key === 'readStatus') openReadStatus(row)
          else if (key === 'delete') handleDelete(row)
        }}
      />
    </div> },
  ]

  return <>
    <TablePageLayout
      actions={<PageHead title={t('admin.announcements.title')} description={t('admin.announcements.description')} />}
      filters={<div className="filter-bar">
        <div className="filter-field filter-field--search">
          <span className="input-label">{t('common.search')}</span>
          <input
            value={searchQuery}
            onChange={event => handleSearch(event.target.value)}
            type="text"
            placeholder={t('admin.announcements.searchAnnouncements')}
            className="input"
          />
        </div>
        <div className="filter-field">
          <span className="input-label">{t('common.status')}</span>
          <Select value={filters.status} options={statusFilterOptions} onChange={value => handleStatusChange(String(value ?? ''))} />
        </div>
        <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          <button onClick={() => void loadAnnouncements()} disabled={loading} className="btn btn-secondary" title={t('common.refresh')}>
            <Icon name="refresh" size="md" className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={openCreateDialog} className="btn btn-primary shrink-0 whitespace-nowrap">
            <Icon name="plus" size="md" className="mr-1" />
            {t('admin.announcements.createAnnouncement')}
          </button>
        </div>
      </div>}
      table={<DataTable
        columns={columns}
        data={announcements}
        loading={loading}
        serverSideSort
        defaultSortKey="created_at"
        defaultSortOrder="desc"
        onSortChange={handleSort}
        emptyState={<EmptyState
          title={t('empty.noData')}
          description={t('admin.announcements.createFirstAnnouncement')}
          action={<button type="button" className="btn btn-primary" onClick={openCreateDialog}>
            <Icon name="plus" size="md" className="mr-1.5" />
            {t('admin.announcements.createAnnouncement')}
          </button>}
        />}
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
      open={showEditDialog}
      title={editingAnnouncement ? t('admin.announcements.editAnnouncement') : t('admin.announcements.createAnnouncement')}
      width="wide"
      onClose={closeEdit}
      footer={<div className="flex justify-end gap-3">
        <button type="button" onClick={closeEdit} className="btn btn-secondary">
          {t('common.cancel')}
        </button>
        <button data-testid="announcement-save" type="submit" form="announcement-form" disabled={saving} className="btn btn-primary">
          {saving ? t('common.saving') : t('common.save')}
        </button>
      </div>}
    >
      <form id="announcement-form" onSubmit={event => void handleSave(event)} className="space-y-4">
        <section className="modal-section">
        <div>
          <label className="input-label">{t('admin.announcements.form.title')}</label>
          <input value={form.title} onChange={event => setForm(previous => ({ ...previous, title: event.target.value }))} type="text" className="input" required />
        </div>
        <div>
          <label className="input-label">{t('admin.announcements.form.content')}</label>
          <textarea value={form.content} onChange={event => setForm(previous => ({ ...previous, content: event.target.value }))} rows={6} className="input" required></textarea>
        </div>
        </section>
        <section className="modal-section">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="input-label">{t('admin.announcements.form.status')}</label>
            <Select value={form.status} options={statusOptions} onChange={value => setForm(previous => ({ ...previous, status: String(value) as Announcement['status'] }))} />
          </div>
          <div>
            <label className="input-label">{t('admin.announcements.form.notifyMode')}</label>
            <Select value={form.notify_mode} options={notifyModeOptions} onChange={value => setForm(previous => ({ ...previous, notify_mode: String(value) as Announcement['notify_mode'] }))} />
            <p className="input-hint">{t('admin.announcements.form.notifyModeHint')}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="input-label">{t('admin.announcements.form.startsAt')}</label>
            <DateTimePicker
              aria-label={t('admin.announcements.form.startsAt')}
              value={form.starts_at_str}
              onChange={value => setForm(previous => ({ ...previous, starts_at_str: value }))}
              type="datetime-local"
              max="9999-12-31T23:59"
              className="input"
            />
            <p className="input-hint">{t('admin.announcements.form.startsAtHint')}</p>
          </div>
          <div>
            <label className="input-label">{t('admin.announcements.form.endsAt')}</label>
            <DateTimePicker
              aria-label={t('admin.announcements.form.endsAt')}
              value={form.ends_at_str}
              onChange={value => setForm(previous => ({ ...previous, ends_at_str: value }))}
              type="datetime-local"
              max="9999-12-31T23:59"
              className="input"
            />
            <p className="input-hint">{t('admin.announcements.form.endsAtHint')}</p>
          </div>
        </div>
        </section>
        <AnnouncementTargetingEditor
          value={form.targeting}
          groups={subscriptionGroups}
          onChange={targeting => setForm(previous => ({ ...previous, targeting }))}
        />
      </form>
    </Dialog>

    <ConfirmDialog
      open={showDeleteDialog}
      title={t('admin.announcements.deleteAnnouncement')}
      message={t('admin.announcements.deleteConfirm')}
      confirmText={t('common.delete')}
      cancelText={t('common.cancel')}
      danger
      onConfirm={() => void confirmDelete()}
      onClose={() => setShowDeleteDialog(false)}
    />

    <AnnouncementReadStatusDialog
      show={showReadStatusDialog}
      announcementId={readStatusAnnouncementId}
      onClose={() => setShowReadStatusDialog(false)}
    />

    <AnnouncementPopup
      announcement={previewAnnouncement}
      preview
      onClose={() => setPreviewAnnouncement(null)}
    />
  </>
}
