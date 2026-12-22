import { useLayoutEffect, useRef, useState, useEffect, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import type { Account } from '@/types'
import { supportsAccountQuota } from '@/utils/accountQuota'

type MenuHandler = (account: Account) => void
const ITEM = 'flex w-full items-center gap-2 px-4 py-2 text-sm hover:surface-hover surface-control'
const viewportPadding = 8

/** Port of components/admin/account/AccountActionMenu.vue (anchored, body-portaled action menu). */
export function AccountActionMenu({ show, account, anchorRect, onClose, onTest, onStats, onSchedule, onUsageAlert, onDuplicate, onReauth, onRefreshToken, onRecoverState, onResetQuota, onSetPrivacy, onCreateSparkShadow }: {
  show: boolean; account: Account | null; anchorRect: DOMRect | null; onClose: () => void
  onTest: MenuHandler; onStats: MenuHandler; onSchedule: MenuHandler; onUsageAlert: MenuHandler; onDuplicate: MenuHandler; onReauth: MenuHandler
  onRefreshToken: MenuHandler; onRecoverState: MenuHandler; onResetQuota: MenuHandler; onSetPrivacy: MenuHandler; onCreateSparkShadow: MenuHandler
}) {
  const { t } = useTranslation()
  const menuRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [position, setPosition] = useState({ top: viewportPadding, left: viewportPadding })
  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => {
    if (!show) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [show, onClose])
  // Measure after rendering; menu items and translated labels can change its size.
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el || !anchorRect) return
    const update = () => {
      const { width, height } = el.getBoundingClientRect()
      const gap = 4
      const maxTop = viewport.height - height - viewportPadding
      const top = anchorRect.bottom + gap <= maxTop ? anchorRect.bottom + gap : anchorRect.top - height - gap
      const left = viewport.width < 768 ? anchorRect.left + anchorRect.width / 2 - width / 2 : anchorRect.right - width
      setPosition(current => {
        const next = { top: Math.max(viewportPadding, Math.min(top, maxTop)), left: Math.max(viewportPadding, Math.min(left, viewport.width - width - viewportPadding)) }
        return current.top === next.top && current.left === next.left ? current : next
      })
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [show, anchorRect, viewport, account])
  if (!show || !anchorRect) return null

  const style: CSSProperties = { top: `${position.top}px`, left: `${position.left}px`, maxWidth: `${Math.max(0, viewport.width - viewportPadding * 2)}px`, maxHeight: `${Math.max(0, viewport.height - viewportPadding * 2)}px` }
  const now = new Date()
  const modelLimits = (account?.extra as Record<string, unknown> | undefined)?.model_rate_limits as Record<string, { rate_limit_reset_at: string }> | undefined
  const isRateLimited = !!(account?.rate_limit_reset_at && new Date(account.rate_limit_reset_at) > now) ||
    (!!modelLimits && Object.values(modelLimits).some(info => new Date(info.rate_limit_reset_at) > now))
  const isOverloaded = !!account?.overload_until && new Date(account.overload_until) > now
  const isTempUnschedulable = !!account?.temp_unschedulable_until && new Date(account.temp_unschedulable_until) > now
  const hasRecoverableState = account?.status === 'error' || isRateLimited || isOverloaded || isTempUnschedulable
  const isAntigravityOAuth = account?.platform === 'antigravity' && account?.type === 'oauth'
  const isOpenAIOAuth = account?.platform === 'openai' && account?.type === 'oauth'
  // Linked shadow accounts (parent_account_id) hold no credentials; credential/privacy actions do not apply.
  const isShadow = account?.parent_account_id != null
  const isOpenAIOAuthParent = isOpenAIOAuth && !isShadow
  const supportsPrivacy = (isAntigravityOAuth || isOpenAIOAuth) && !isShadow
  const canDuplicate = !!account && account.parent_account_id == null && ['apikey', 'upstream', 'bedrock', 'service_account'].includes(account.type)
  const hasQuotaLimit = supportsAccountQuota(account?.type) && ((account?.quota_limit ?? 0) > 0 || (account?.quota_daily_limit ?? 0) > 0 || (account?.quota_weekly_limit ?? 0) > 0)
  const act = (handler: MenuHandler) => () => { if (!account) return; handler(account); onClose() }

  return createPortal(<div>
    <div className="fixed inset-0 z-[9998]" onClick={onClose} />
    <div ref={menuRef} className="action-menu-content fixed z-[9999] w-52 overflow-y-auto overscroll-contain shadow-lg ring-1 ring-black/5 surface-panel" style={style} onClick={event => event.stopPropagation()}>
      <div className="space-y-0.5 p-1.5">
        {account && <>
          <button onClick={act(onTest)} className={ITEM}><Icon name="play" size="sm" className="text-green-500" strokeWidth={2} />{t('admin.accounts.testConnection')}</button>
          <button onClick={act(onStats)} className={ITEM}><Icon name="chart" size="sm" className="text-indigo-500" />{t('admin.accounts.viewStats')}</button>
          <button onClick={act(onSchedule)} className={ITEM}><Icon name="clock" size="sm" className="text-orange-500" />{t('admin.scheduledTests.schedule')}</button>
          <button onClick={act(onUsageAlert)} className={ITEM}><Icon name="bell" size="sm" className="text-green-600" />{t('admin.usageAlert.menu')}</button>
          {canDuplicate && <button onClick={act(onDuplicate)} className={ITEM}><Icon name="copy" size="sm" className="text-sky-500" />{t('admin.accounts.duplicateAccount')}</button>}
          {(account.type === 'oauth' || account.type === 'setup-token') && !isShadow && <>
            {account.platform !== 'zhipu' && <button onClick={act(onReauth)} className={`${ITEM} text-blue-600`}><Icon name="link" size="sm" />{t('admin.accounts.reAuthorize')}</button>}
            {account.platform !== 'deepseek' && account.platform !== 'zhipu' && <button onClick={act(onRefreshToken)} title={t('admin.accounts.refreshTokenHint')} className={`${ITEM} text-purple-600`}><Icon name="refresh" size="sm" />{t('admin.accounts.refreshToken')}</button>}
          </>}
          {isOpenAIOAuthParent && <button onClick={act(onCreateSparkShadow)} className={`${ITEM} text-amber-600`}><Icon name="sparkles" size="sm" />{t('admin.accounts.createSparkShadow')}</button>}
          {supportsPrivacy && <button onClick={act(onSetPrivacy)} className={`${ITEM} text-emerald-600`}><Icon name="shield" size="sm" />{t('admin.accounts.setPrivacy')}</button>}
          {hasRecoverableState && <div className="my-1 border-t border-[var(--surface-edge)]" />}
          {hasRecoverableState && <button onClick={act(onRecoverState)} className={`${ITEM} text-emerald-600`}><Icon name="sync" size="sm" />{t('admin.accounts.recoverState')}</button>}
          {hasQuotaLimit && <button onClick={act(onResetQuota)} className={`${ITEM} text-primary-600`}><Icon name="refresh" size="sm" />{t('admin.accounts.resetQuota')}</button>}
        </>}
      </div>
    </div>
  </div>, document.body)
}
export default AccountActionMenu
