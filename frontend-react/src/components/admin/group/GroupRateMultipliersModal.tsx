/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/group/GroupRateMultipliersModal.vue
import { useSetup, ref, computed, watch, onUnmounted, useI18n, cls, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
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
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const loading = ref(false)
    const saving = ref(false)
    const serverEntries = ref<GroupRateMultiplierEntry[]>([])
    const localEntries = ref<LocalEntry[]>([])
    const searchQuery = ref('')
    const searchResults = ref<AdminUser[]>([])
    const showDropdown = ref(false)
    const selectedUser = ref<AdminUser | null>(null)
    const newRate = ref<number | null>(null)
    const currentPage = ref(1)
    const pageSize = ref(10)
    const batchFactor = ref<number | null>(null)

    let searchTimeout: ReturnType<typeof setTimeout>
    let loadVersion = 0

    const platformColorClass = computed(() => {
      switch (props.group?.platform) {
        case 'anthropic': return 'text-orange-700 dark:text-orange-400'
        case 'openai': return 'text-emerald-700 dark:text-emerald-400'
        case 'antigravity': return 'text-purple-700 dark:text-purple-400'
        default: return 'text-blue-700 dark:text-blue-400'
      }
    })

    // 是否显示"最终倍率"预览列
    const showFinalRate = computed(() => {
      return batchFactor.value != null && batchFactor.value > 0 && batchFactor.value !== 1
    })

    // 计算最终倍率预览
    const computeFinalRate = (rate: number | null | undefined) => {
      const base = rate ?? props.group?.rate_multiplier ?? 1
      if (!batchFactor.value) return base
      return parseFloat((base * batchFactor.value).toFixed(6))
    }

    // 检测是否有未保存的修改
    const isDirty = computed(() => {
      if (localEntries.value.length !== serverEntries.value.length) return true
      const serverMap = new Map(serverEntries.value.map(e => [e.user_id, e.rate_multiplier ?? null]))
      return localEntries.value.some(e => serverMap.get(e.user_id) !== (e.rate_multiplier ?? null))
    })

    const paginatedLocalEntries = computed(() => {
      const start = (currentPage.value - 1) * pageSize.value
      return localEntries.value.slice(start, start + pageSize.value)
    })

    const cloneEntries = (entries: GroupRateMultiplierEntry[]): LocalEntry[] => {
      return entries.map(e => ({ ...e }))
    }

    const loadEntries = async () => {
      if (!props.group) return
      const version = loadVersion
      loading.value = true
      serverEntries.value = []
      localEntries.value = []
      try {
        const raw = await adminAPI.groups.getGroupRateMultipliers(props.group.id)
        if (version !== loadVersion) return
        // 仅显示已设置 rate_multiplier 的条目；rpm_override 在另一个弹窗管理，保留不动
        serverEntries.value = raw.filter(e => e.rate_multiplier != null)
        localEntries.value = cloneEntries(serverEntries.value)
        adjustPage()
      } catch (error) {
        if (version !== loadVersion) return
        appStore.showError(t('admin.groups.failedToLoad'))
        console.error('Error loading group rate multipliers:', error)
      } finally {
        if (version === loadVersion) loading.value = false
      }
    }

    const adjustPage = () => {
      const totalPages = Math.max(1, Math.ceil(localEntries.value.length / pageSize.value))
      if (currentPage.value > totalPages) {
        currentPage.value = totalPages
      }
    }

    watch([() => props.show, () => props.group?.id], ([show]) => {
      loadVersion++
      if (show && props.group) {
        currentPage.value = 1
        batchFactor.value = null
        searchQuery.value = ''
        searchResults.value = []
        selectedUser.value = null
        newRate.value = null
        loadEntries()
      }
    })

    const handlePageSizeChange = (newSize: number) => {
      pageSize.value = newSize
      currentPage.value = 1
    }

    const handleSearchUsers = () => {
      clearTimeout(searchTimeout)
      selectedUser.value = null
      if (!searchQuery.value.trim()) {
        searchResults.value = []
        showDropdown.value = false
        return
      }
      searchTimeout = setTimeout(async () => {
        try {
          const res = await adminAPI.users.list(1, 10, { search: searchQuery.value.trim() })
          searchResults.value = res.items
          showDropdown.value = true
        } catch {
          searchResults.value = []
        }
      }, 300)
    }

    const selectUser = (user: AdminUser) => {
      selectedUser.value = user
      searchQuery.value = user.email
      showDropdown.value = false
      searchResults.value = []
    }

    // 本地添加（或覆盖已有用户）
    const handleAddLocal = () => {
      if (!selectedUser.value || !newRate.value) return
      const user = selectedUser.value
      const idx = localEntries.value.findIndex(e => e.user_id === user.id)
      const entry: LocalEntry = {
        user_id: user.id,
        user_name: user.username || '',
        user_email: user.email,
        user_notes: user.notes || '',
        user_status: user.status || 'active',
        rate_multiplier: newRate.value,
        rpm_override: null
      }
      if (idx >= 0) {
        localEntries.value[idx] = entry
      } else {
        localEntries.value.push(entry)
      }
      searchQuery.value = ''
      selectedUser.value = null
      newRate.value = null
      adjustPage()
    }

    // 本地修改倍率
    const updateLocalRate = (userId: number, value: string) => {
      const entry = localEntries.value.find(e => e.user_id === userId)
      if (!entry) return
      if (value.trim() === '') {
        localEntries.value = localEntries.value.map((entry) =>
          entry.user_id === userId ? { ...entry, rate_multiplier: null } : entry,
        )
        return
      }
      const num = parseFloat(value)
      if (!Number.isFinite(num) || num <= 0) return
      localEntries.value = localEntries.value.map((entry) =>
        entry.user_id === userId ? { ...entry, rate_multiplier: num } : entry,
      )
    }

    // 本地删除
    const removeLocal = (userId: number) => {
      localEntries.value = localEntries.value.filter(e => e.user_id !== userId)
      adjustPage()
    }

    // 批量乘数应用到本地
    const applyBatchFactor = () => {
      if (!batchFactor.value || batchFactor.value <= 0) return
      for (const entry of localEntries.value) {
        if (entry.rate_multiplier != null) {
          entry.rate_multiplier = parseFloat((entry.rate_multiplier * batchFactor.value).toFixed(6))
        }
      }
      batchFactor.value = null
    }

    // 本地清空
    const clearAllLocal = () => {
      localEntries.value = []
    }

    // 取消：恢复到服务器数据
    const handleCancel = () => {
      localEntries.value = cloneEntries(serverEntries.value)
      batchFactor.value = null
      adjustPage()
    }

    // 保存：一次性提交所有数据（只提交 rate_multiplier；rpm_override 由独立弹窗管理）
    const handleSave = async () => {
      if (!props.group) return
      saving.value = true
      try {
        const entries = localEntries.value
          .filter(e => e.rate_multiplier != null)
          .map(e => ({
            user_id: e.user_id,
            rate_multiplier: e.rate_multiplier as number
          }))
        await adminAPI.groups.batchSetGroupRateMultipliers(props.group.id, entries)
        appStore.showSuccess(t('admin.groups.rateSaved'))
        emit('success')
        emit('close')
      } catch (error) {
        appStore.showError(t('admin.groups.failedToSave'))
        console.error('Error saving rate multipliers:', error)
      } finally {
        saving.value = false
      }
    }

    // 关闭时如果有未保存修改，先恢复
    const handleClose = () => {
      if (isDirty.value) {
        localEntries.value = cloneEntries(serverEntries.value)
      }
      emit('close')
    }

    // 点击外部关闭下拉
    const handleClickOutside = () => {
      showDropdown.value = false
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('click', handleClickOutside)
    }
    onUnmounted(() => {
      loadVersion++
      clearTimeout(searchTimeout)
      document.removeEventListener('click', handleClickOutside)
    })

    return { t, handleClose, handleSearchUsers, selectUser, handleAddLocal, applyBatchFactor, clearAllLocal, updateLocalRate, computeFinalRate, removeLocal, handlePageSizeChange, handleCancel, handleSave, platformColorClass, showDropdown, searchQuery, searchResults, newRate, selectedUser, batchFactor, localEntries, loading, showFinalRate, paginatedLocalEntries, currentPage, pageSize, isDirty, saving }
  }, props)
  const { t, handleClose, handleSearchUsers, selectUser, handleAddLocal, applyBatchFactor, clearAllLocal, updateLocalRate, computeFinalRate, removeLocal, handlePageSizeChange, handleCancel, handleSave, platformColorClass, showDropdown, searchQuery, searchResults, newRate, selectedUser, batchFactor, localEntries, loading, showFinalRate, paginatedLocalEntries, currentPage, pageSize, isDirty, saving } = $s
  return (
    <>
      <BaseDialog open={props.show} title={t('admin.groups.rateMultipliersTitle')} width="wide" onClose={handleClose}>
              {props.group ? <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg surface-inset px-4 py-2.5 text-sm">
                    <span className={cls("inline-flex items-center gap-1.5", platformColorClass.value)}>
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
                          onInput={handleSearchUsers}
                          onFocus={($event: any) => showDropdown.value = true}
                          value={searchQuery.value ?? ''}
                          onChange={($event: any) => { searchQuery.value = $event.target.value }} />
                        {showDropdown.value && searchResults.value.length > 0 ? <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
                            {vFor(searchResults.value, (user) => (<button className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:surface-hover surface-control"
                                type="button"
                                onClick={($event: any) => selectUser(user)}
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
                          value={newRate.value ?? ''}
                          onChange={($event: any) => { newRate.value = toNumber($event.target.value) }} />
                      </div>
                      <button className="btn btn-primary shrink-0"
                        type="button"
                        disabled={!selectedUser.value || !newRate.value}
                        onClick={handleAddLocal}>{t('common.add')}</button>
                    </div>
                    {localEntries.value.length > 0 ? <div className="mt-3 flex items-center gap-3 border-t border-[var(--surface-edge)] pt-3">
                        <span className="text-xs font-medium surface-muted">{t('admin.groups.batchAdjust')}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs surface-muted">×</span>
                          <input className="hide-spinner w-20 rounded border border-[var(--surface-edge)] surface-inset px-2 py-1 text-center text-sm transition-colors focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500/20"
                            type="number"
                            step="0.1"
                            min="0"
                            autoComplete="off"
                            placeholder="0.5"
                            value={batchFactor.value ?? ''}
                            onChange={($event: any) => { batchFactor.value = toNumber($event.target.value) }} />
                          <button className="btn btn-primary btn-sm shrink-0 px-2.5 py-1 text-xs"
                            type="button"
                            disabled={!batchFactor.value || batchFactor.value <= 0}
                            onClick={applyBatchFactor}>{t('admin.groups.applyMultiplier')}</button>
                        </div>
                        <div className="ml-auto">
                          <button className="rounded-lg border border-red-200 bg-red-50/[0.15] px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-100/25 dark:border-red-800 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/40"
                            type="button"
                            onClick={clearAllLocal}>{t('admin.groups.clearAll')}</button>
                        </div>
                      </div> : null}
                  </div>
                  {loading.value ? <div className="flex justify-center py-6">
                      <svg className="h-6 w-6 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    </div> : <div>
                      <h4 className="mb-2 text-sm font-medium surface-muted">{t('admin.groups.rateMultipliers')}{" ("}{localEntries.value.length}{") "}</h4>
                      {localEntries.value.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.groups.noRateMultipliers')}</div> : <div>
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
                                    {showFinalRate.value ? <th className="px-3 py-2 text-left text-xs font-medium text-primary-600 dark:text-primary-400">{t('admin.groups.finalRate')}</th> : null}
                                    <th className="w-10 px-2 py-2"></th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--surface-edge)]">
                                  {vFor(paginatedLocalEntries.value, (entry) => (<tr className="hover:surface-hover" key={entry.user_id}>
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
                                        <input className="hide-spinner w-20 rounded border border-[var(--surface-edge)] surface-inset px-2 py-1 text-center text-sm font-medium transition-colors focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500/20"
                                          type="number"
                                          step="0.001"
                                          min="0.001"
                                          autoComplete="off"
                                          value={entry.rate_multiplier ?? ''}
                                          placeholder={String(props.group?.rate_multiplier ?? 1)}
                                          onBlur={($event: any) => updateLocalRate(entry.user_id, ($event.target as HTMLInputElement).value)} />
                                      </td>
                                      {showFinalRate.value ? <td className="whitespace-nowrap px-3 py-2 font-medium text-primary-600 dark:text-primary-400">{computeFinalRate(entry.rate_multiplier)}</td> : null}
                                      <td className="px-2 py-2">
                                        <button className="rounded p-1 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 dark:hover:text-red-400 surface-control surface-muted"
                                          type="button"
                                          onClick={($event: any) => removeLocal(entry.user_id)}><Icon name="trash" size="sm" /></button>
                                      </td>
                                    </tr>))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                          <Pagination total={localEntries.value.length}
                            page={currentPage.value}
                            pageSize={pageSize.value}
                            onPageChange={($event: any) => currentPage.value = $event}
                            onPageSizeChange={handlePageSizeChange} />
                        </div>}
                    </div>}
                  <div className="flex items-center gap-3 border-t border-[var(--surface-edge)] pt-4">
                    {isDirty.value ? <Fragment><span className="text-xs text-amber-600 dark:text-amber-400">{t('admin.groups.unsavedChanges')}</span><button className="text-xs font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
                          type="button"
                          onClick={handleCancel}>{t('admin.groups.revertChanges')}</button></Fragment> : null}
                    <div className="ml-auto flex items-center gap-3">
                      <button className="btn btn-sm px-4 py-1.5" type="button" onClick={handleClose}>{t('common.close')}</button>
                      {isDirty.value ? <button className="btn btn-primary btn-sm px-4 py-1.5" type="button" disabled={saving.value} onClick={handleSave}>
                          {saving.value ? <Icon className="mr-1 animate-spin" name="refresh" size="sm" /> : null}
                          {t('common.save')}
                        </button> : null}
                    </div>
                  </div>
                </div> : null}
            </BaseDialog>
    </>
  )
}
