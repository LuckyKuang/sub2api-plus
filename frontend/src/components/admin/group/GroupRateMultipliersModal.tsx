/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { GroupRateMultiplierEntry } from '@/api/admin/groups'
import type { AdminGroup, AdminUser } from '@/types'
import { platformLabel } from '@/utils/platformColors'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import PlatformIcon from '@/components/common/PlatformIcon'
import { Icon } from '@/components/common/Icon'
import { Pagination } from '@/components/common/Pagination'

interface LocalEntry extends GroupRateMultiplierEntry {}

interface Props {
  show: boolean
  group: AdminGroup | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function GroupRateMultipliersModal(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverEntries, setServerEntries] = useState<GroupRateMultiplierEntry[]>([])
  const [localEntries, setLocalEntries] = useState<LocalEntry[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<AdminUser[]>([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null)
  const [newRate, setNewRate] = useState<number | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [batchFactor, setBatchFactor] = useState<number | null>(null)

  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const loadVersion = useRef(0)
  const localEntriesRef = useRef(localEntries)
  localEntriesRef.current = localEntries
  const serverEntriesRef = useRef(serverEntries)
  serverEntriesRef.current = serverEntries
  const currentPageRef = useRef(currentPage)
  currentPageRef.current = currentPage
  const pageSizeRef = useRef(pageSize)
  pageSizeRef.current = pageSize

  const platformColorClass = (() => {
    switch (props.group?.platform) {
      case 'anthropic': return 'text-orange-700 dark:text-orange-400'
      case 'openai': return 'text-emerald-700 dark:text-emerald-400'
      case 'antigravity': return 'text-purple-700 dark:text-purple-400'
      default: return 'text-blue-700 dark:text-blue-400'
    }
  })()

  // 是否显示"最终倍率"预览列
  const showFinalRate = batchFactor != null && batchFactor > 0 && batchFactor !== 1

  // 计算最终倍率预览
  const computeFinalRate = (rate: number | null | undefined) => {
    const base = rate ?? props.group?.rate_multiplier ?? 1
    if (!batchFactor) return base
    return parseFloat((base * batchFactor).toFixed(6))
  }

  // 检测是否有未保存的修改
  const isDirty = (() => {
    if (localEntries.length !== serverEntries.length) return true
    const serverMap = new Map(serverEntries.map(e => [e.user_id, e.rate_multiplier ?? null]))
    return localEntries.some(e => serverMap.get(e.user_id) !== (e.rate_multiplier ?? null))
  })()

  const paginatedLocalEntries = (() => {
    const start = (currentPage - 1) * pageSize
    return localEntries.slice(start, start + pageSize)
  })()

  const cloneEntries = (entries: GroupRateMultiplierEntry[]): LocalEntry[] => {
    return entries.map(e => ({ ...e }))
  }

  const adjustPageFor = (entries: LocalEntry[], page: number, size: number) => {
    const totalPages = Math.max(1, Math.ceil(entries.length / size))
    if (page > totalPages) {
      currentPageRef.current = totalPages
      setCurrentPage(totalPages)
    }
  }

  const loadEntries = async () => {
    const group = propsRef.current.group
    if (!group) return
    const version = loadVersion.current
    setLoading(true)
    serverEntriesRef.current = []
    setServerEntries([])
    localEntriesRef.current = []
    setLocalEntries([])
    try {
      const raw = await adminAPI.groups.getGroupRateMultipliers(group.id)
      if (version !== loadVersion.current) return
      // 仅显示已设置 rate_multiplier 的条目；rpm_override 在另一个弹窗管理，保留不动
      const entries = raw.filter(e => e.rate_multiplier != null)
      serverEntriesRef.current = entries
      setServerEntries(entries)
      const cloned = cloneEntries(entries)
      localEntriesRef.current = cloned
      setLocalEntries(cloned)
      adjustPageFor(cloned, currentPageRef.current, pageSizeRef.current)
    } catch (error) {
      if (version !== loadVersion.current) return
      useAppStore.getState().showError(tRef.current('admin.groups.failedToLoad'))
      console.error('Error loading group rate multipliers:', error)
    } finally {
      if (version === loadVersion.current) setLoading(false)
    }
  }

  const previousOpen = useRef({ show: props.show, groupId: props.group?.id })
  useEffect(() => {
    const prev = previousOpen.current
    const next = { show: props.show, groupId: props.group?.id }
    previousOpen.current = next
    if (prev.show === next.show && prev.groupId === next.groupId) return
    loadVersion.current++
    if (next.show && props.group) {
      currentPageRef.current = 1
      setCurrentPage(1)
      setBatchFactor(null)
      setSearchQuery('')
      setSearchResults([])
      setSelectedUser(null)
      setNewRate(null)
      void loadEntries()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show, props.group?.id])

  const handlePageSizeChange = (newSize: number) => {
    pageSizeRef.current = newSize
    setPageSize(newSize)
    currentPageRef.current = 1
    setCurrentPage(1)
  }

  const handleSearchUsers = (value: string) => {
    clearTimeout(searchTimeout.current)
    setSelectedUser(null)
    if (!value.trim()) {
      setSearchResults([])
      setShowDropdown(false)
      return
    }
    searchTimeout.current = setTimeout(async () => {
      try {
        const res = await adminAPI.users.list(1, 10, { search: value.trim() })
        setSearchResults(res.items)
        setShowDropdown(true)
      } catch {
        setSearchResults([])
      }
    }, 300)
  }

  const selectUser = (user: AdminUser) => {
    setSelectedUser(user)
    setSearchQuery(user.email)
    setShowDropdown(false)
    setSearchResults([])
  }

  // 本地添加（或覆盖已有用户）
  const handleAddLocal = () => {
    if (!selectedUser || !newRate) return
    const user = selectedUser
    const current = localEntriesRef.current
    const idx = current.findIndex(e => e.user_id === user.id)
    const entry: LocalEntry = {
      user_id: user.id,
      user_name: user.username || '',
      user_email: user.email,
      user_notes: user.notes || '',
      user_status: user.status || 'active',
      rate_multiplier: newRate,
      rpm_override: null
    }
    const next = idx >= 0
      ? current.map((item, index) => index === idx ? entry : item)
      : [...current, entry]
    localEntriesRef.current = next
    setLocalEntries(next)
    setSearchQuery('')
    setSelectedUser(null)
    setNewRate(null)
    adjustPageFor(next, currentPageRef.current, pageSizeRef.current)
  }

  // 本地修改倍率
  const updateLocalRate = (userId: number, value: string) => {
    const entry = localEntriesRef.current.find(e => e.user_id === userId)
    if (!entry) return
    if (value.trim() === '') {
      const next = localEntriesRef.current.map((item) =>
        item.user_id === userId ? { ...item, rate_multiplier: null } : item,
      )
      localEntriesRef.current = next
      setLocalEntries(next)
      return
    }
    const num = parseFloat(value)
    if (!Number.isFinite(num) || num <= 0) return
    const next = localEntriesRef.current.map((item) =>
      item.user_id === userId ? { ...item, rate_multiplier: num } : item,
    )
    localEntriesRef.current = next
    setLocalEntries(next)
  }

  // 本地删除
  const removeLocal = (userId: number) => {
    const next = localEntriesRef.current.filter(e => e.user_id !== userId)
    localEntriesRef.current = next
    setLocalEntries(next)
    adjustPageFor(next, currentPageRef.current, pageSizeRef.current)
  }

  // 批量乘数应用到本地
  const applyBatchFactor = () => {
    if (!batchFactor || batchFactor <= 0) return
    const next = localEntriesRef.current.map((entry) => (
      entry.rate_multiplier != null
        ? { ...entry, rate_multiplier: parseFloat((entry.rate_multiplier * batchFactor).toFixed(6)) }
        : entry
    ))
    localEntriesRef.current = next
    setLocalEntries(next)
    setBatchFactor(null)
  }

  // 本地清空
  const clearAllLocal = () => {
    localEntriesRef.current = []
    setLocalEntries([])
  }

  // 取消：恢复到服务器数据
  const handleCancel = () => {
    const next = cloneEntries(serverEntriesRef.current)
    localEntriesRef.current = next
    setLocalEntries(next)
    setBatchFactor(null)
    adjustPageFor(next, currentPageRef.current, pageSizeRef.current)
  }

  // 保存：一次性提交所有数据（只提交 rate_multiplier；rpm_override 由独立弹窗管理）
  const handleSave = async () => {
    const group = propsRef.current.group
    if (!group) return
    setSaving(true)
    try {
      const entries = localEntriesRef.current
        .filter(e => e.rate_multiplier != null)
        .map(e => ({
          user_id: e.user_id,
          rate_multiplier: e.rate_multiplier as number
        }))
      await adminAPI.groups.batchSetGroupRateMultipliers(group.id, entries)
      useAppStore.getState().showSuccess(tRef.current('admin.groups.rateSaved'))
      emit('success')
      emit('close')
    } catch (error) {
      useAppStore.getState().showError(tRef.current('admin.groups.failedToSave'))
      console.error('Error saving rate multipliers:', error)
    } finally {
      setSaving(false)
    }
  }

  // 关闭时如果有未保存修改，先恢复
  const handleClose = () => {
    if (isDirty) {
      const next = cloneEntries(serverEntriesRef.current)
      localEntriesRef.current = next
      setLocalEntries(next)
    }
    emit('close')
  }

  useEffect(() => {
    const handleClickOutside = () => { setShowDropdown(false) }
    document.addEventListener('click', handleClickOutside)
    return () => {
      loadVersion.current++
      clearTimeout(searchTimeout.current)
      document.removeEventListener('click', handleClickOutside)
    }
  }, [])

  return (
    <>
      <BaseDialog open={props.show} title={t('admin.groups.rateMultipliersTitle')} width="wide" onClose={handleClose}>
              {props.group ? <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg surface-inset px-4 py-2.5 text-sm">
                    <span className={cls("inline-flex items-center gap-1.5", platformColorClass)}>
                      <PlatformIcon platform={props.group.platform} size="sm" />
                      {" "}
                      {t('admin.groups.platforms.' + props.group.platform, platformLabel(props.group.platform))}
                    </span>
                    <span className="surface-muted">|</span>
                    <span className="font-medium text-gray-900 dark:text-white">{props.group.name}</span>
                    <span className="surface-muted">|</span>
                    <span className="surface-muted">{t('admin.groups.columns.rateMultiplier')}{": "}{props.group.rate_multiplier}{"x "}</span>
                  </div>
                  <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                    <h4 className="mb-2 text-sm font-medium surface-muted">{t('admin.groups.addUserRate')}</h4>
                    <div className="flex items-end gap-2">
                      <div className="relative flex-1">
                        <input className="input w-full"
                          type="text"
                          autoComplete="off"
                          placeholder={t('admin.groups.searchUserPlaceholder')}
                          onFocus={() => setShowDropdown(true)}
                          value={searchQuery ?? ''}
                          onChange={($event: any) => { const value = $event.target.value; setSearchQuery(value); handleSearchUsers(value) }} />
                        {showDropdown && searchResults.length > 0 ? <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
                            {searchResults.map((user) => (<button className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:surface-hover surface-control"
                                type="button"
                                onClick={() => selectUser(user)}
                                key={user.id}>
                                <span className="surface-muted">#{user.id}</span>
                                <span className="text-gray-900 dark:text-white">{user.username || user.email}</span>
                                {user.username ? <span className="text-xs surface-muted">{user.email}</span> : null}
                              </button>))}
                          </div> : null}
                      </div>
                      <div className="w-24">
                        <input className="hide-spinner input w-full"
                          type="number"
                          step="0.001"
                          min="0"
                          autoComplete="off"
                          placeholder="1.0"
                          value={newRate ?? ''}
                          onChange={($event: any) => { setNewRate(Number($event.target.value)) }} />
                      </div>
                      <button className="btn btn-primary shrink-0"
                        type="button"
                        disabled={!selectedUser || !newRate}
                        onClick={handleAddLocal}>{t('common.add')}</button>
                    </div>
                    {localEntries.length > 0 ? <div className="mt-3 flex items-center gap-3 border-t border-[var(--surface-edge)] pt-3">
                        <span className="text-xs font-medium surface-muted">{t('admin.groups.batchAdjust')}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs surface-muted">×</span>
                          <input className="hide-spinner w-20 rounded border border-[var(--surface-edge)] surface-inset px-2 py-1 text-center text-sm transition-colors focus:border-primary-500 focus:outline-hidden focus:ring-1 focus:ring-primary-500/20"
                            type="number"
                            step="0.1"
                            min="0"
                            autoComplete="off"
                            placeholder="0.5"
                            value={batchFactor ?? ''}
                            onChange={($event: any) => { setBatchFactor(Number($event.target.value)) }} />
                          <button className="btn btn-primary btn-sm shrink-0 px-2.5 py-1 text-xs"
                            type="button"
                            disabled={!batchFactor || batchFactor <= 0}
                            onClick={applyBatchFactor}>{t('admin.groups.applyMultiplier')}</button>
                        </div>
                        <div className="ml-auto">
                          <button className="rounded-lg border border-red-200 bg-red-50/[0.15] px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-100/25 dark:border-red-800 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/40"
                            type="button"
                            onClick={clearAllLocal}>{t('admin.groups.clearAll')}</button>
                        </div>
                      </div> : null}
                  </div>
                  {loading ? <div className="flex justify-center py-6">
                      <svg className="h-6 w-6 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    </div> : <div>
                      <h4 className="mb-2 text-sm font-medium surface-muted">{t('admin.groups.rateMultipliers')}{" ("}{localEntries.length}{") "}</h4>
                      {localEntries.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.groups.noRateMultipliers')}</div> : <div>
                          <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                            <div className="record-table-scroll max-h-[420px] overflow-auto">
                              <table className="record-table w-full min-w-max text-sm">
                                <thead className="sticky top-0 z-[1]">
                                  <tr className="border-b border-[var(--surface-edge)] surface-inset">
                                    <th className="px-3 py-2 text-left text-xs font-medium surface-muted">{t('admin.groups.columns.userEmail')}</th>
                                    <th className="px-3 py-2 text-left text-xs font-medium surface-muted">ID</th>
                                    <th className="px-3 py-2 text-left text-xs font-medium surface-muted">{t('admin.groups.columns.userName')}</th>
                                    <th className="px-3 py-2 text-left text-xs font-medium surface-muted">{t('admin.groups.columns.userNotes')}</th>
                                    <th className="px-3 py-2 text-left text-xs font-medium surface-muted">{t('admin.groups.columns.userStatus')}</th>
                                    <th className="px-3 py-2 text-left text-xs font-medium surface-muted">{t('admin.groups.columns.rateMultiplier')}</th>
                                    {showFinalRate ? <th className="px-3 py-2 text-left text-xs font-medium text-primary-600 dark:text-primary-400">{t('admin.groups.finalRate')}</th> : null}
                                    <th className="w-10 px-2 py-2"></th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--surface-edge)]">
                                  {paginatedLocalEntries.map((entry) => (<tr className="hover:surface-hover" key={entry.user_id}>
                                      <td className="px-3 py-2 surface-muted">{entry.user_email}</td>
                                      <td className="whitespace-nowrap px-3 py-2 surface-muted">{entry.user_id}</td>
                                      <td className="whitespace-nowrap px-3 py-2 text-gray-900 dark:text-white">{entry.user_name || '-'}</td>
                                      <td className="max-w-[160px] truncate px-3 py-2 surface-muted" title={entry.user_notes}>{entry.user_notes || '-'}</td>
                                      <td className="whitespace-nowrap px-3 py-2">
                                        <span className={cls([
                                'inline-flex rounded-md px-2 py-0.5 text-xs font-medium',
                                entry.user_status === 'active'
                                  ? 'bg-green-100/[0.15] text-green-700 dark:bg-green-900/30 dark:text-green-400'
                                  : 'surface-inset text-gray-600 dark:text-gray-400'
                              ])}>{entry.user_status}</span>
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-2">
                                        <input className="hide-spinner w-20 rounded border border-[var(--surface-edge)] surface-inset px-2 py-1 text-center text-sm font-medium transition-colors focus:border-primary-500 focus:outline-hidden focus:ring-1 focus:ring-primary-500/20"
                                          type="number"
                                          step="0.001"
                                          min="0.001"
                                          autoComplete="off"
                                          value={entry.rate_multiplier ?? ''}
                                          placeholder={String(props.group?.rate_multiplier ?? 1)}
                                          onBlur={($event: any) => updateLocalRate(entry.user_id, ($event.target as HTMLInputElement).value)} />
                                      </td>
                                      {showFinalRate ? <td className="whitespace-nowrap px-3 py-2 font-medium text-primary-600 dark:text-primary-400">{computeFinalRate(entry.rate_multiplier)}</td> : null}
                                      <td className="px-2 py-2">
                                        <button className="rounded p-1 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                                          type="button"
                                          onClick={() => removeLocal(entry.user_id)}><Icon name="trash" size="sm" /></button>
                                      </td>
                                    </tr>))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                          <Pagination total={localEntries.length}
                            page={currentPage}
                            pageSize={pageSize}
                            onPageChange={($event: any) => { currentPageRef.current = $event; setCurrentPage($event) }}
                            onPageSizeChange={handlePageSizeChange} />
                        </div>}
                    </div>}
                  <div className="flex items-center gap-3 border-t border-[var(--surface-edge)] pt-4">
                    {isDirty ? <Fragment><span className="text-xs text-amber-600 dark:text-amber-400">{t('admin.groups.unsavedChanges')}</span><button className="text-xs font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                          type="button"
                          onClick={handleCancel}>{t('admin.groups.revertChanges')}</button></Fragment> : null}
                    <div className="ml-auto flex items-center gap-3">
                      <button className="btn btn-sm px-4 py-1.5" type="button" onClick={handleClose}>{t('common.close')}</button>
                      {isDirty ? <button className="btn btn-primary btn-sm px-4 py-1.5" type="button" disabled={saving} onClick={handleSave}>
                          {saving ? <Icon className="mr-1 animate-spin" name="refresh" size="sm" /> : null}
                          {t('common.save')}
                        </button> : null}
                    </div>
                  </div>
                </div> : null}
            </BaseDialog>
    </>
  )
}
