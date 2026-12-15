import { useTranslation } from 'react-i18next'
import { EmptyState } from './primitives'
import { Icon } from './Icon'
import type { ReactNode } from 'react'

/** Adapter exposing Vue EmptyState's actionText/actionIcon API over the React primitive. */
export default function VueEmptyState({ icon, title, description, actionText, actionIcon = true, message, size = 'md', onAction, action }: {
  icon?: React.ReactNode
  /** Vue `#action` slot content. */
  action?: ReactNode
  title?: string
  description?: string
  actionText?: string
  actionTo?: unknown
  actionIcon?: boolean
  message?: string
  size?: 'sm' | 'md' | 'lg'
  onAction?: () => void
}) {
  const { t } = useTranslation()
  const displayTitle = title || t('common.noData')
  const displayDescription = description || message || ''
  const resolvedAction = action ?? (actionText ? <button type="button" className={'btn btn-primary' + (size === 'sm' ? ' btn-sm' : '')} onClick={onAction}>
    {actionIcon && <Icon name="plus" size={size === 'sm' ? 'sm' : 'md'} className="mr-1.5" />}
    {actionText}
  </button> : undefined)
  return <EmptyState icon={icon} title={displayTitle} description={displayDescription} action={resolvedAction} size={size} />
}
