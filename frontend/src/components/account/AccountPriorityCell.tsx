import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { update as updateAccount } from '@/api/admin/accounts'
import { adminSupportContext, supportRequestGeneration, supportTransitioning } from '@/utils/adminSupportContext'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { Account } from '@/types'

const MIN_PRIORITY = 1
const MAX_PRIORITY = 9999
// Rapid clicks are coalesced into one save.
const SAVE_DEBOUNCE_MS = 450
const clamp = (value: number) => Math.min(MAX_PRIORITY, Math.max(MIN_PRIORITY, Math.round(value)))

const STEP_BTN = 'flex h-full w-6 items-center justify-center opacity-0 transition hover:surface-hover hover:text-primary-600 focus:opacity-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent disabled:hover:text-gray-300 dark:disabled:text-dark-600 dark:disabled:hover:text-dark-600 group-hover/priority:opacity-100 group-focus-within/priority:opacity-100 dark:hover:text-primary-400 [@media(hover:none)]:opacity-100 surface-control surface-muted'

/** Port of components/account/AccountPriorityCell.vue. */
export function AccountPriorityCell({ account, onUpdated, onError }: { account: Account; onUpdated?: (account: Account) => void; onError?: (message: string) => void }) {
  const { t } = useTranslation()
  const [draft, setDraftState] = useState(account.priority)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const generation = useRef(supportRequestGeneration())
  const canSave = () => !adminSupportContext.value && !supportTransitioning.value && generation.current === supportRequestGeneration()
  const draftRef = useRef(draft)
  const accountRef = useRef(account)
  accountRef.current = account
  const savingRef = useRef(false)
  const editingRef = useRef(false)
  const callbacks = useRef({ onUpdated, onError })
  callbacks.current = { onUpdated, onError }
  const setDraft = (value: number) => { draftRef.current = value; setDraftState(value) }
  const dirty = draft !== account.priority

  useEffect(() => { if (!savingRef.current && !timer.current && !editingRef.current) setDraft(account.priority) }, [account.priority])
  useEffect(() => { editingRef.current = editing }, [editing])

  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  const save = async () => {
    clearTimer()
    const target = draftRef.current
    if (!canSave() || target === accountRef.current.priority) return
    savingRef.current = true
    setSaving(true)
    try {
      const updated = await updateAccount(accountRef.current.id, { priority: target })
      if (canSave()) callbacks.current.onUpdated?.(updated)
    } catch (error) {
      if (!canSave()) return
      setDraft(accountRef.current.priority)
      callbacks.current.onError?.(extractApiErrorMessage(error, t('admin.accounts.priorityQuick.failed')))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save
  const scheduleSave = () => { clearTimer(); timer.current = setTimeout(() => void saveRef.current(), SAVE_DEBOUNCE_MS) }
  // Flush unsaved edits on unmount (page change / refresh).
  useEffect(() => () => { if (timer.current) void saveRef.current() }, [])

  const step = (delta: number) => {
    if (savingRef.current) return
    const next = clamp(draftRef.current + delta)
    if (next === draftRef.current) return
    setDraft(next)
    scheduleSave()
  }
  const startEditing = () => {
    if (savingRef.current) return
    clearTimer()
    setInputValue(String(draftRef.current))
    setEditing(true)
    setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 0)
  }
  const nudgeInput = (delta: number) => {
    const current = Number.parseInt(inputValue, 10)
    setInputValue(String(clamp((Number.isFinite(current) ? current : draftRef.current) + delta)))
  }
  const commitInput = () => {
    if (!editingRef.current) return
    editingRef.current = false
    setEditing(false)
    const parsed = Number.parseInt(inputValue.trim(), 10)
    if (Number.isFinite(parsed)) setDraft(clamp(parsed))
    void save()
  }
  const cancelInput = () => {
    editingRef.current = false
    setEditing(false)
    if (!savingRef.current) setDraft(account.priority)
  }

  return <div className={`group/priority inline-flex h-7 items-center rounded-lg border transition-colors duration-150 ${editing || dirty
    ? 'border-primary-300 bg-primary-50/70 dark:border-primary-700 dark:bg-primary-900/20'
    : 'border-transparent hover:border-[var(--surface-edge)] hover:surface-hover dark:hover:border-dark-600 dark:hover:surface-hover'}`} data-testid="account-priority-cell">
    <button type="button" className={`${STEP_BTN} rounded-l-lg ${editing || dirty ? 'opacity-100!' : ''}`} disabled={saving || draft <= MIN_PRIORITY}
      title={t('admin.accounts.priorityQuick.raise')} aria-label={t('admin.accounts.priorityQuick.raise')} data-testid="account-priority-decrement" onClick={() => step(-1)}>
      <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M2.5 6h7" /></svg>
    </button>
    {editing ? <input ref={inputRef} value={inputValue} onChange={event => setInputValue(event.target.value)} type="text" inputMode="numeric"
      className="h-full w-10 border-0 bg-transparent p-0 text-center font-mono text-sm tabular-nums text-gray-900 focus:outline-hidden focus:ring-0 dark:text-white"
      aria-label={t('admin.accounts.columns.priority')} data-testid="account-priority-input"
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); commitInput() }
        else if (event.key === 'Escape') { event.preventDefault(); cancelInput() }
        else if (event.key === 'ArrowUp') { event.preventDefault(); nudgeInput(1) }
        else if (event.key === 'ArrowDown') { event.preventDefault(); nudgeInput(-1) }
      }} onBlur={commitInput} />
      : <button type="button" className={`relative flex h-full min-w-[2rem] items-center justify-center px-1 font-mono text-sm tabular-nums transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 surface-control ${dirty ? 'font-semibold text-primary-600 dark:text-primary-400' : 'text-gray-700 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'}`}
        disabled={saving} title={t('admin.accounts.priorityQuick.editHint')} data-testid="account-priority-value" onClick={startEditing}>
        {draft}
        {saving && <span className="console-data-mark absolute -right-0.5 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-primary-500" data-testid="account-priority-saving" />}
      </button>}
    <button type="button" className={`${STEP_BTN} rounded-r-lg ${editing || dirty ? 'opacity-100!' : ''}`} disabled={saving || draft >= MAX_PRIORITY}
      title={t('admin.accounts.priorityQuick.lower')} aria-label={t('admin.accounts.priorityQuick.lower')} data-testid="account-priority-increment" onClick={() => step(1)}>
      <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M2.5 6h7M6 2.5v7" /></svg>
    </button>
  </div>
}
export default AccountPriorityCell
