import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog } from './overlay'
import { Icon } from './Icon'
import './DetailWorkspace.css'

interface DetailWorkspaceProps {
  show: boolean
  title: string
  workspace?: boolean
  onClose: () => void
  children?: ReactNode
  detail?: ReactNode
}

/** Port of components/common/DetailWorkspace.vue */
export function DetailWorkspace({ show, title, workspace, onClose, children, detail }: DetailWorkspaceProps) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const originRef = useRef<HTMLElement | null>(null)
  const [docked, setDocked] = useState(false)

  useEffect(() => {
    if (show) originRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    else {
      const origin = originRef.current
      queueMicrotask(() => { if (origin?.isConnected) origin.focus({ preventScroll: true }) })
    }
  }, [show])

  useEffect(() => {
    if (show && docked) queueMicrotask(() => panelRef.current?.focus({ preventScroll: true }))
  }, [show, docked])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (show && docked && event.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [show, docked, onClose])

  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof ResizeObserver === 'undefined') return
    // Fits the 1,044px admin table + 440px detail + 24px gap, including card insets.
    const observer = new ResizeObserver(([entry]) => { if (entry) setDocked(entry.contentRect.width >= 1520) })
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  const open = show && docked
  return <div ref={rootRef} className={'detail-workspace' + (open ? ' detail-workspace-open' : '') + (workspace ? ' detail-workspace-contained' : '')}>
    <div className="detail-workspace-content min-w-0">{children}</div>
    {open && <aside ref={panelRef} tabIndex={-1} className="detail-workspace-panel card focus:outline-hidden" aria-label={title}>
      <div className="detail-workspace-header flex items-center justify-between gap-3 border-b border-[var(--surface-edge)] p-4">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" className="btn btn-ghost btn-icon" aria-label={t('inspection.close')} onClick={onClose}><Icon name="x" size="md" /></button>
      </div>
      <div className="detail-workspace-detail min-h-0 overflow-y-auto overscroll-contain p-4">{detail}</div>
    </aside>}
    <Dialog open={show && !docked} title={title} placement="right" onClose={onClose}>{detail}</Dialog>
  </div>
}

export default DetailWorkspace
