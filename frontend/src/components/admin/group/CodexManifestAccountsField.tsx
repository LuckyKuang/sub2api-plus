import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import accountsAPI from '@/api/admin/accounts'
import { Icon } from '@/components/common/Icon'
import { Toggle } from '@/components/common/Toggle'
import { useKeyedDebouncedSearch } from '@/composables/useKeyedDebouncedSearch'
import type { CodexModelsManifestConfig } from '@/types'

export interface CodexManifestAccountsFieldHandle { validate: () => boolean; resetValidation: () => void }
interface SimpleAccount { id: number; name: string }

/** Port of components/admin/group/CodexManifestAccountsField.vue. */
export const CodexManifestAccountsField = forwardRef<CodexManifestAccountsFieldHandle, {
  groupId: number
  value: CodexModelsManifestConfig
  onChange: (value: CodexModelsManifestConfig) => void
  /** Saved account id -> name map; unresolved ids render as #<id>. */
  accountNames?: Record<number, string>
}>(function CodexManifestAccountsField({ groupId, value, onChange, accountNames }, ref) {
  const { t } = useTranslation()
  // Names of accounts picked in this session, so tags never flash #<id>.
  const [localNames, setLocalNames] = useState<Record<number, string>>({})
  const [searchKeyword, setSearchKeyword] = useState('')
  const [searchResults, setSearchResults] = useState<SimpleAccount[]>([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [showValidationError, setShowValidationError] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setShowDropdown(false)
    }
    document.addEventListener('click', onDocumentClick)
    return () => document.removeEventListener('click', onDocumentClick)
  }, [])

  const runner = useKeyedDebouncedSearch<SimpleAccount[]>({
    delay: 300,
    search: async (keyword, { signal }) => {
      const res = await accountsAPI.list(1, 20, { search: keyword, platform: 'openai', group: String(groupId) }, { signal })
      return res.items.map(account => ({ id: account.id, name: account.name }))
    },
    onSuccess: (_key, result) => setSearchResults(result),
    onError: () => setSearchResults([]),
  })

  const emitUpdate = (patch: Partial<CodexModelsManifestConfig>) => onChange({ ...value, ...patch })
  const accountLabel = (id: number) => accountNames?.[id] ?? localNames[id] ?? `#${id}`
  const search = (keyword: string) => runner.trigger('codex-manifest', keyword)

  useImperativeHandle(ref, () => ({
    validate: () => {
      if (value.enabled && value.account_ids.length === 0) { setShowValidationError(true); return false }
      setShowValidationError(false)
      return true
    },
    resetValidation: () => setShowValidationError(false),
  }), [value])

  return <div className="border-t border-[var(--surface-edge)] pt-4 mt-4 dark:border-dark-400">
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <label className="text-sm font-medium surface-muted">{t('admin.groups.codexModelsManifest.title')}</label>
        <p className="mt-1 text-xs surface-muted">{t('admin.groups.codexModelsManifest.hint')}</p>
      </div>
      <Toggle data-testid="codex-manifest-toggle" aria-label={t('admin.groups.codexModelsManifest.enable')} modelValue={value.enabled} onChange={enabled => emitUpdate({ enabled })} />
    </div>
    {value.enabled ? <div>
      <p className="mb-2 text-xs surface-muted">{t('admin.groups.codexModelsManifest.enabledHint')}</p>
      <label className="input-label">{t('admin.groups.codexModelsManifest.accounts')}</label>
      {value.account_ids.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5" data-testid="codex-manifest-selected-tags">
        {value.account_ids.map(id => <span key={id} className="inline-flex items-center gap-1 rounded-md bg-primary-100/[0.15] px-2.5 py-1 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
          {accountLabel(id)}
          <button type="button" className="ml-0.5 text-primary-500 hover:text-primary-700 dark:hover:text-primary-200 surface-control" aria-label={`remove account ${id}`}
            onClick={() => emitUpdate({ account_ids: value.account_ids.filter(accountId => accountId !== id) })}><Icon name="x" size="xs" /></button>
        </span>)}
      </div>}
      <div className="relative" ref={containerRef}>
        <input value={searchKeyword} type="text" className="input text-sm" data-testid="codex-manifest-search" placeholder={t('admin.groups.codexModelsManifest.searchPlaceholder')}
          onChange={event => { setSearchKeyword(event.target.value); search(event.target.value) }}
          onFocus={() => { setShowDropdown(true); if (searchResults.length === 0) search(searchKeyword) }} />
        {showDropdown && (searchResults.length > 0 || searchKeyword.trim() !== '') && <div className="absolute z-50 mt-1 max-h-48 w-full overflow-auto rounded-lg border shadow-lg border-[var(--surface-edge)] surface-panel" data-testid="codex-manifest-dropdown">
          {searchResults.length === 0 && <p className="px-3 py-2 text-sm surface-muted" data-testid="codex-manifest-search-empty">{t('admin.groups.codexModelsManifest.searchEmpty')}</p>}
          {searchResults.map(account => {
            const selected = value.account_ids.includes(account.id)
            return <button key={account.id} type="button" className={`w-full px-3 py-2 text-left text-sm hover:surface-hover surface-control${selected ? ' opacity-50' : ''}`} disabled={selected}
              onClick={() => {
                if (selected) return
                setLocalNames(names => ({ ...names, [account.id]: account.name }))
                emitUpdate({ account_ids: [...value.account_ids, account.id] })
                setSearchKeyword(''); setShowDropdown(false); setShowValidationError(false)
              }}>
              <span>{account.name}</span><span className="ml-2 text-xs surface-muted">#{account.id}</span>
            </button>
          })}
        </div>}
      </div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <label className="text-sm surface-muted">{t('admin.groups.codexModelsManifest.fallback')}</label>
          <p className="mt-1 text-xs surface-muted">{t('admin.groups.codexModelsManifest.fallbackHint')}</p>
        </div>
        <Toggle data-testid="codex-manifest-fallback-toggle" aria-label={t('admin.groups.codexModelsManifest.fallback')} modelValue={value.fallback_to_scheduler} onChange={fallback_to_scheduler => emitUpdate({ fallback_to_scheduler })} />
      </div>
      {showValidationError && <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="codex-manifest-validation-error">{t('admin.groups.codexModelsManifest.selectAtLeastOne')}</p>}
    </div> : <p className="text-xs surface-muted">{t('admin.groups.codexModelsManifest.disabledHint')}</p>}
  </div>
})
