import type { ReactNode } from 'react'
import { Dialog } from './overlay'

interface DetailContentHostProps {
  embedded?: boolean
  show: boolean
  title: string
  placement?: 'center' | 'right'
  onClose?: () => void
  children?: ReactNode
  footer?: ReactNode
}

/** Port of components/common/DetailContentHost.vue */
export function DetailContentHost({ embedded, show, title, placement, onClose, children, footer }: DetailContentHostProps) {
  if (embedded && show) return <div className="min-w-0">{children}{footer}</div>
  if (!embedded) return <Dialog open={show} title={title} placement={placement === 'right' ? 'right' : 'center'} onClose={() => onClose?.()}>
    {children}
    {footer && <div className="mt-4 flex justify-end gap-2">{footer}</div>}
  </Dialog>
  return null
}

export default DetailContentHost
