import type { ReactNode } from 'react'
import { Dialog } from './overlay'

interface DetailContentHostProps {
  embedded?: boolean
  show: boolean
  title: string
  width?: 'narrow' | 'normal' | 'wide' | 'extra-wide' | 'full'
  placement?: 'center' | 'right'
  closeOnClickOutside?: boolean
  onClose?: () => void
  children?: ReactNode
  footer?: ReactNode
}

/** Port of components/common/DetailContentHost.vue */
export function DetailContentHost({ embedded, show, title, width, placement, closeOnClickOutside, onClose, children, footer }: DetailContentHostProps) {
  if (embedded && show) return <div className="min-w-0">{children}{footer}</div>
  if (!embedded) return <Dialog open={show} title={title} width={width} placement={placement === 'right' ? 'right' : 'center'} closeOnClickOutside={closeOnClickOutside} onClose={() => onClose?.()} footer={footer}>
    {children}
  </Dialog>
  return null
}

export default DetailContentHost
