import type { ReactNode } from 'react'
import { cx } from '@/components/common/primitives'

/** Page-level action toolbar card. The page title and description live in the
 * top bar card (driven by usePageMeta), so a head without actions renders
 * nothing and the page's only `h1` stays in the shell header. */
export function PageHead({ actions, className }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string
}) {
  if (!actions) return null
  return <header className={cx('card workspace-fixed page-head-card', className)}>
    <div className="page-head-actions">{actions}</div>
  </header>
}
