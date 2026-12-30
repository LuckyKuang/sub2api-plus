/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { Portal } from '@/components/common/overlay'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import { formatDateTime } from '@/utils/format'
import type { AdminUser, AdminGroup } from '@/types'
import type { AdminAPIKeySummary } from '@/api/admin/apiKeySummary'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { GroupBadge } from '@/components/common/GroupBadge'
import GroupOptionItem from '@/components/common/GroupOptionItem'

interface Props { show: boolean; user: AdminUser | null
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserApiKeysModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [apiKeys, setApiKeys] = useState<AdminAPIKeySummary[]>([])
  const [allGroups, setAllGroups] = useState<AdminGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [updatingKeyIds, setUpdatingKeyIds] = useState<Set<number>>(() => new Set())
  const [groupSelectorKeyId, setGroupSelectorKeyId] = useState<number | null>(null)
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number } | null>(null)
  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const groupButtonRefs = useRef(new Map<number, HTMLElement>())
  const groupButtonRefSetters = useRef(new Map<number, (el: any) => void>())
  const loadGeneration = useRef(0)
  const groupsGeneration = useRef(0)
  const groupSelectorKeyIdRef = useRef(groupSelectorKeyId)
  groupSelectorKeyIdRef.current = groupSelectorKeyId

  const selectedKeyForGroup = groupSelectorKeyId === null
    ? null
    : apiKeys.find((k) => k.id === groupSelectorKeyId) || null

  const getGroupButtonRef = (keyId: number) => {
    let fn = groupButtonRefSetters.current.get(keyId)
    if (!fn) {
      fn = (el: any) => {
        if (el instanceof HTMLElement) {
          if (groupButtonRefs.current.get(keyId) !== el) groupButtonRefs.current.set(keyId, el)
        } else if (groupButtonRefs.current.has(keyId)) {
          groupButtonRefs.current.delete(keyId)
        }
      }
      groupButtonRefSetters.current.set(keyId, fn)
    }
    return fn
  }

  const load = async () => {
    const user = propsRef.current.user
    if (!user) return
    const generation = ++loadGeneration.current
    const userId = user.id
    setLoading(true)
    setUpdatingKeyIds(new Set())
    try {
      const res = await adminAPI.users.getUserApiKeys(userId)
      if (generation !== loadGeneration.current || userId !== propsRef.current.user?.id) return
      setApiKeys(res.items || [])
    } catch (error) {
      if (generation !== loadGeneration.current || userId !== propsRef.current.user?.id) return
      console.error('Failed to load API keys:', error)
    } finally {
      if (generation === loadGeneration.current) setLoading(false)
    }
  }

  const loadGroups = async () => {
    const generation = ++groupsGeneration.current
    try {
      const groups = await adminAPI.groups.getAll()
      if (generation !== groupsGeneration.current) return
      setAllGroups(groups)
    } catch (error) {
      if (generation !== groupsGeneration.current) return
      console.error('Failed to load groups:', error)
    }
  }

  const DROPDOWN_HEIGHT = 272 // max-h-64 = 16rem = 256px + padding
  const DROPDOWN_GAP = 4

  const openGroupSelector = (key: AdminAPIKeySummary) => {
    if (groupSelectorKeyId === key.id) {
      closeGroupSelector()
    } else {
      const buttonEl = groupButtonRefs.current.get(key.id)
      if (buttonEl) {
        const rect = buttonEl.getBoundingClientRect()
        const spaceBelow = window.innerHeight - rect.bottom
        const openUpward = spaceBelow < DROPDOWN_HEIGHT && rect.top > spaceBelow
        setDropdownPosition({
          top: openUpward ? rect.top - DROPDOWN_HEIGHT - DROPDOWN_GAP : rect.bottom + DROPDOWN_GAP,
          left: rect.left
        })
      }
      setGroupSelectorKeyId(key.id)
    }
  }

  const closeGroupSelector = () => {
    setGroupSelectorKeyId(null)
    setDropdownPosition(null)
  }

  const changeGroup = async (key: AdminAPIKeySummary, newGroupId: number | null) => {
    closeGroupSelector()
    if (updatingKeyIds.has(key.id) || key.group_id === newGroupId || (!key.group_id && newGroupId === null)) return

    setUpdatingKeyIds(prev => {
      const next = new Set(prev)
      next.add(key.id)
      return next
    })
    const generation = loadGeneration.current
    const userId = propsRef.current.user?.id
    try {
      const result = await adminAPI.apiKeys.updateApiKeyGroup(key.id, newGroupId)
      if (generation !== loadGeneration.current || userId !== propsRef.current.user?.id) return
      // Update local data
      setApiKeys(current => {
        const idx = current.findIndex((k) => k.id === key.id)
        if (idx === -1) return current
        const next = [...current]
        next[idx] = result.api_key
        return next
      })
      if (result.auto_granted_group_access && result.granted_group_name) {
        useAppStore.getState().showSuccess(t('admin.users.groupChangedWithGrant', { group: result.granted_group_name }))
      } else {
        useAppStore.getState().showSuccess(t('admin.users.groupChangedSuccess'))
      }
    } catch (error: any) {
      if (generation !== loadGeneration.current || userId !== propsRef.current.user?.id) return
      useAppStore.getState().showError(error?.message || t('admin.users.groupChangeFailed'))
    } finally {
      if (generation === loadGeneration.current) {
        setUpdatingKeyIds(prev => {
          if (!prev.has(key.id)) return prev
          const next = new Set(prev)
          next.delete(key.id)
          return next
        })
      }
    }
  }

  const handleClose = () => {
    closeGroupSelector()
    emit('close')
  }

  const previousOpen = useRef({ show: props.show, userId: props.user?.id })
  useEffect(() => {
    const prev = previousOpen.current
    const next = { show: props.show, userId: props.user?.id }
    previousOpen.current = next
    if (prev.show === next.show && prev.userId === next.userId) return
    if (next.show && props.user) {
      void load()
      void loadGroups()
    } else {
      loadGeneration.current++
      groupsGeneration.current++
      closeGroupSelector()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show, props.user?.id])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && groupSelectorKeyIdRef.current !== null) {
        event.stopPropagation()
        closeGroupSelector()
      }
    }

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        // Check if the click is on one of the group trigger buttons
        for (const el of groupButtonRefs.current.values()) {
          if (el.contains(target)) return
        }
        closeGroupSelector()
      }
    }

    document.addEventListener('click', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('click', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [])

  return (
    <>
      <BaseDialog open={props.show} title={t('admin.users.userApiKeys')} width="wide" onClose={handleClose}>
        {props.user ? <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-lg surface-inset p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
              <span className="text-lg font-medium text-primary-700 dark:text-primary-300">{props.user.email.charAt(0).toUpperCase()}</span>
            </div>
            <div>
              <p className="font-medium text-gray-900 dark:text-white">{props.user.email}</p>
              <p className="text-sm surface-muted">{props.user.username}</p>
            </div>
          </div>
          {loading ? <div className="flex justify-center py-8">
            <svg className="h-8 w-8 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          </div> : apiKeys.length === 0 ? <div className="py-8 text-center"><p className="text-sm surface-muted">{t('admin.users.noApiKeys')}</p></div> : <div className="max-h-96 space-y-3 overflow-y-auto" onScroll={closeGroupSelector} ref={scrollContainerRef}>
            {apiKeys.map((key) => (<div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-4" key={key.id}>
              <div className="flex items-start justify-between">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="font-medium text-gray-900 dark:text-white">{key.name}</span>
                    <span className={cls(['badge text-xs', key.status === 'active' ? 'badge-success' : 'badge-danger'])}>{t('keys.status.' + key.status)}</span>
                  </div>
                  <p className="text-xs surface-muted">#{key.id}{" · "}{t('admin.support.apiKeyConfidentiality')}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs surface-muted">
                <div className="flex items-center gap-1">
                  <span>{t('admin.users.group')}:</span>
                  <button className="-mx-1 -my-0.5 flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:surface-hover surface-control"
                    onClick={() => openGroupSelector(key)}
                    disabled={updatingKeyIds.has(key.id)}
                    ref={getGroupButtonRef(key.id)}>
                    {key.group_id && key.group ? <GroupBadge name={key.group.name}
                      platform={key.group.platform}
                      subscriptionType={key.group.subscription_type}
                      rateMultiplier={key.group.rate_multiplier}
                      peakRateEnabled={key.group.peak_rate_enabled}
                      peakStart={key.group.peak_start}
                      peakEnd={key.group.peak_end}
                      peakRateMultiplier={key.group.peak_rate_multiplier} /> : <span className="italic surface-muted">{t('admin.users.none')}</span>}
                    {updatingKeyIds.has(key.id) ? <svg className="h-3 w-3 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg> : <svg className="h-3 w-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 15L12 18.75 15.75 15m-7.5-6L12 5.25 15.75 9"></path>
                    </svg>}
                  </button>
                </div>
                <div className="flex items-center gap-1"><span>{t('admin.users.columns.created')}{": "}{formatDateTime(key.created_at)}</span></div>
              </div>
            </div>))}
          </div>}
        </div> : null}
      </BaseDialog>
      <Portal>{groupSelectorKeyId !== null && dropdownPosition ? <div className="animate-in fade-in slide-in-from-top-2 fixed z-[100000020] w-64 overflow-hidden shadow-lg ring-1 ring-black/5 duration-200 dark:ring-white/10 surface-panel"
        style={sty({ top: dropdownPosition.top + 'px', left: dropdownPosition.left + 'px' })}
        ref={dropdownRef}>
        <div className="max-h-64 overflow-y-auto p-1.5">
          <button className={cls([
            'flex w-full items-center rounded-lg px-3 py-2 text-sm transition-colors',
            !selectedKeyForGroup?.group_id
              ? 'bg-primary-50/[0.15] dark:bg-primary-900/20'
              : 'hover:surface-hover dark:hover:surface-hover'
          ])}
            onClick={() => changeGroup(selectedKeyForGroup!, null)}>
            <span className="italic surface-muted">{t('admin.users.none')}</span>
            {!selectedKeyForGroup?.group_id ? <svg className="ml-auto h-4 w-4 shrink-0 text-primary-600 dark:text-primary-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg> : null}
          </button>
          {allGroups.map((group) => (<button className={cls([
            'flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors',
            selectedKeyForGroup?.group_id === group.id
              ? 'bg-primary-50/[0.15] dark:bg-primary-900/20'
              : 'hover:surface-hover dark:hover:surface-hover'
          ])}
            onClick={() => changeGroup(selectedKeyForGroup!, group.id)}
            key={group.id}>
            <GroupOptionItem name={group.name}
              platform={group.platform}
              subscriptionType={group.subscription_type}
              rateMultiplier={group.rate_multiplier}
              peakRateEnabled={group.peak_rate_enabled}
              peakStart={group.peak_start}
              peakEnd={group.peak_end}
              peakRateMultiplier={group.peak_rate_multiplier}
              description={group.description}
              selected={selectedKeyForGroup?.group_id === group.id} />
          </button>))}
        </div>
      </div> : null}</Portal>
    </>
  )
}
