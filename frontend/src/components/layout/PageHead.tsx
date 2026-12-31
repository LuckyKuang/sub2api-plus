import type { ReactNode } from 'react'
import { cx } from '@/components/common/primitives'

/** Shared T1/T2/T3 page head card: title, description and primary actions.
 * The shell top bar carries the page's h1, so the head card title is a plain
 * label to avoid duplicate page-title headings. */
export function PageHead({ title, description, actions, className }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string
}) {
  return <header className={cx('card workspace-fixed page-head-card', className)}>
    <div className="page-head-copy">
      <div className="page-head-title">{title}</div>
      {description && <p className="page-head-desc">{description}</p>}
    </div>
    {actions && <div className="page-head-actions">{actions}</div>}
  </header>
}
