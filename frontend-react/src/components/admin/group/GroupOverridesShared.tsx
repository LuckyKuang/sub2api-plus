import { useEffect, useRef, useState } from 'react'
import usersAPI from '@/api/admin/users'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import type { AdminGroup, AdminUser } from '@/types'
import { platformLabel } from '@/utils/platformColors'
import { useTranslation } from 'react-i18next'
import './groupOverrides.css'

export const platformColorClass = (platform?: string) => {
  switch (platform) {
    case 'anthropic': return 'text-orange-700 dark:text-orange-400'
    case 'openai': return 'text-emerald-700 dark:text-emerald-400'
    case 'antigravity': return 'text-purple-700 dark:text-purple-400'
    default: return 'text-blue-700 dark:text-blue-400'
  }
}

export function GroupOverridesSummary({ group, labelKey, value }: { group: AdminGroup; labelKey: string; value: string | number }) {
  const { t } = useTranslation()
  return <div className="flex flex-wrap items-center gap-3 rounded-lg surface-inset px-4 py-2.5 text-sm">
    <span className={`inline-flex items-center gap-1.5 ${platformColorClass(group.platform)}`}>
      <PlatformIcon platform={group.platform} size="sm" />
      {t('admin.groups.platforms.' + group.platform, platformLabel(group.platform))}
    </span>
    <span className="surface-muted">|</span>
    <span className="font-medium text-gray-900 dark:text-white">{group.name}</span>
    <span className="surface-muted">|</span>
    <span className="surface-muted">{t(labelKey)}: {value}</span>
  </div>
}

export function UserStatusBadge({ status }: { status: string }) {
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${status === 'active'
    ? 'bg-green-100/[0.15] text-green-700 dark:bg-green-900/30 dark:text-green-400'
    : 'surface-inset text-gray-600 dark:text-gray-400'}`}>{status}</span>
}

export function Spinner() {
  return <div className="flex justify-center py-6">
    <svg className="h-6 w-6 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  </div>
}

/** User search input with a dropdown of matches (debounced 300ms), shared by both override dialogs. */
export function useUserSearch(open: boolean) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<AdminUser[]>([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [selected, setSelected] = useState<AdminUser | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    const close = () => setShowDropdown(false)
    document.addEventListener('click', close)
    return () => { document.removeEventListener('click', close); clearTimeout(timer.current) }
  }, [])
  useEffect(() => { if (open) { setQuery(''); setResults([]); setSelected(null) } }, [open])
  const onInput = (value: string) => {
    setQuery(value)
    clearTimeout(timer.current)
    setSelected(null)
    if (!value.trim()) { setResults([]); setShowDropdown(false); return }
    timer.current = setTimeout(async () => {
      try {
        const res = await usersAPI.list(1, 10, { search: value.trim() })
        setResults(res.items)
        setShowDropdown(true)
      } catch { setResults([]) }
    }, 300)
  }
  const select = (user: AdminUser) => { setSelected(user); setQuery(user.email); setShowDropdown(false); setResults([]) }
  const reset = () => { setQuery(''); setSelected(null) }
  return { query, results, showDropdown, setShowDropdown, selected, onInput, select, reset }
}

export function UserSearchInput({ search }: { search: ReturnType<typeof useUserSearch> }) {
  const { t } = useTranslation()
  return <div className="relative flex-1" onClick={event => event.nativeEvent.stopImmediatePropagation()}>
    <input value={search.query} type="text" autoComplete="off" className="input w-full" placeholder={t('admin.groups.searchUserPlaceholder')}
      onChange={event => search.onInput(event.target.value)} onFocus={() => search.setShowDropdown(true)} />
    {search.showDropdown && search.results.length > 0 && <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
      {search.results.map(user => <button key={user.id} type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:surface-hover surface-control" onClick={() => search.select(user)}>
        <span className="surface-muted">#{user.id}</span>
        <span className="text-gray-900 dark:text-white">{user.username || user.email}</span>
        {user.username && <span className="text-xs surface-muted">{user.email}</span>}
      </button>)}
    </div>}
  </div>
}
