import type { ReactNode } from 'react'
import { cx } from '@/components/common/primitives'

/** Shared T1/T2/T3 page head card: title, description and primary actions. */
export function PageHead({ title, description, actions, className }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string
}) {
  return <header className={cx('card workspace-fixed page-head-card', className)}>
    <div className="page-head-copy">
      <h1 className="page-head-title">{title}</h1>
      {description && <p className="page-head-desc">{description}</p>}
    </div>
    {actions && <div className="page-head-actions">{actions}</div>}
  </header>
}
