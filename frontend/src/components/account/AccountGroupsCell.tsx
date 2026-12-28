import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { GroupBadge } from '@/components/common/GroupBadge'
import { Icon } from '@/components/common/Icon'
import type { Group } from '@/types'

/** Port of components/account/AccountGroupsCell.vue. */
export function AccountGroupsCell({ groups, maxDisplay = 4 }: { groups: Group[] | null | undefined; maxDisplay?: number }) {
  const { t } = useTranslation()
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  const [showPopover, setShowPopover] = useState(false)
  useEffect(() => {
    if (!showPopover) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowPopover(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showPopover])
  if (!groups || groups.length === 0) return <span className="text-sm surface-muted">-</span>
  const displayGroups = groups.length <= maxDisplay ? groups : groups.slice(0, maxDisplay - 1)
  const hiddenCount = groups.length <= maxDisplay ? 0 : groups.length - (maxDisplay - 1)
  const popoverStyle = (() => {
    if (!moreButtonRef.current || !showPopover) return {}
    const rect = moreButtonRef.current.getBoundingClientRect()
    let top = rect.bottom + 8
    let left = rect.left
    if (top + 280 > window.innerHeight) top = Math.max(8, rect.top - 280)
    if (left + 384 > window.innerWidth) left = Math.max(8, window.innerWidth - 392)
    return { top: `${top}px`, left: `${left}px` }
  })()
  return <div className="relative w-56">
    <div data-test="group-summary" className="flex max-h-14 flex-wrap gap-1 overflow-hidden">
      {displayGroups.map(group => <GroupBadge key={group.id} name={group.name} platform={group.platform} subscriptionType={group.subscription_type}
        rateMultiplier={group.rate_multiplier} showRate={false} title={group.name} className="max-w-24" />)}
      {hiddenCount > 0 && <button ref={moreButtonRef} type="button"
        className="inline-flex cursor-pointer items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
        aria-expanded={showPopover} aria-label={t('admin.accounts.groupCountTotal', { count: groups.length })}
        onClick={event => { event.stopPropagation(); setShowPopover(!showPopover) }}>+{hiddenCount}</button>}
    </div>
    {showPopover && createPortal(<div className="fixed z-50 min-w-48 max-w-96 rounded-lg border border-[var(--surface-edge)] p-3 shadow-lg surface-panel" style={popoverStyle} role="dialog">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-xs font-medium surface-muted">{t('admin.accounts.groupCountTotal', { count: groups.length })}</span>
        <button type="button" className="rounded p-0.5 hover:surface-hover hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted" aria-label={t('common.close')} onClick={() => setShowPopover(false)}>
          <Icon name="x" size="sm" />
        </button>
      </div>
      <div className="flex max-h-64 flex-wrap gap-1.5 overflow-y-auto">
        {groups.map(group => <GroupBadge key={group.id} name={group.name} platform={group.platform} subscriptionType={group.subscription_type}
          rateMultiplier={group.rate_multiplier} showRate={false} title={group.name} truncate={false} className="min-w-0 max-w-full" />)}
      </div>
    </div>, document.body)}
    {showPopover && createPortal(<div className="fixed inset-0 z-40" onClick={() => setShowPopover(false)} />, document.body)}
  </div>
}
export default AccountGroupsCell
