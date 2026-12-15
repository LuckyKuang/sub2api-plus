import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import accountsAPI from '@/api/admin/accounts'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
import { Button, Input } from '@/components/common/primitives'
import { useAdminQuery } from './hooks'
import { useAssistance } from './hooks'

/** Remote account lookup. Search is server-side, so selection is not capped at the first 200 accounts. */
export function RemoteAccountPicker({ label, value, onChange, hint, single = false }: {
  label: string
  value: number[]
  onChange: (value: number[]) => void
  hint?: string
  single?: boolean
}) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [names, setNames] = useState<Record<number, string>>({})
  const selectedKey = value.join(',')
  useEffect(() => {
    let active = true
    const generation = supportRequestGeneration()
    const missing = selectedKey ? selectedKey.split(',').map(Number).filter(id => !names[id]) : []
    void Promise.all(missing.map(id => accountsAPI.getById(id))).then(accounts => {
      if (!active || generation !== supportRequestGeneration()) return
      setNames(current => ({ ...current, ...Object.fromEntries(accounts.map(account => [account.id, account.name])) }))
    }).catch(() => { /* Keep stable numeric labels when an account disappears or cannot be read. */ })
    return () => { active = false }
    // Names are intentionally read from the current closure; selection changes drive resolution.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey])
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])
  const results = useAdminQuery(['admin-remote-account-search', query], signal => accountsAPI.list(1, 50, { search: query }, { signal }), query.length > 0)
  const options = results.data?.items ?? []
  return <fieldset className="space-y-2">
    <legend className="input-label mb-2">{label}</legend>
    <Input label={`Search ${label.toLowerCase()}`} value={search} onChange={setSearch} placeholder={t('adminConsole.searchAllAccountsByNameOrNotes', { defaultValue: 'Search all accounts by name or notes' })} disabled={readOnly} hint={hint ?? 'Results come from the server; there is no 200-account selection ceiling.'} />
    {!!value.length && <div className="flex flex-wrap gap-1" aria-label={`Selected ${label.toLowerCase()}`}>
      {value.map(id => <span key={id} className="inline-flex items-center gap-1 rounded surface-inset px-2 py-1 text-xs">
        {names[id] ?? `Account #${id}`}
        {!readOnly && <Button size="sm" variant="ghost" aria-label={`Remove account ${id}`} onClick={() => onChange(value.filter(entry => entry !== id))}>×</Button>}
      </span>)}
    </div>}
    {query && results.isLoading && <p role="status" className="text-xs surface-muted">Searching accounts…</p>}
    {query && results.error && <p role="alert" className="text-xs text-red-600">{results.error.message}</p>}
    {query && !results.isLoading && !options.length && <p className="text-xs surface-muted">{t('adminConsole.noMatchingAccounts', { defaultValue: 'No matching accounts.' })}</p>}
    {!!options.length && <div className="max-h-48 space-y-1 overflow-auto rounded-lg border border-[var(--surface-edge)] p-2">
      {options.map(account => <button key={account.id} type="button" className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-sm hover:surface-hover" disabled={readOnly || value.includes(account.id)} onClick={() => {
        setNames(current => ({ ...current, [account.id]: account.name }))
        onChange(single ? [account.id] : [...value, account.id])
      }}><span className="min-w-0 truncate">{account.name}</span><span className="shrink-0 text-xs surface-muted">{account.platform} · {account.type}</span></button>)}
    </div>}
  </fieldset>
}
