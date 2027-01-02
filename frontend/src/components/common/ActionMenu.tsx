import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Dropdown } from './overlay'
import { Icon } from './Icon'
import { cx } from './primitives'

export interface ActionMenuItem {
  key: string
  label: ReactNode
  icon?: ReactNode | string
  tone?: 'danger' | 'warning'
  disabled?: boolean
  title?: string
  hidden?: boolean
  mutates?: boolean
}

export function ActionMenu({ items, label, onSelect, className, assistanceReadonly = false }: { items: ActionMenuItem[]; label?: string; onSelect: (key: string) => void; className?: string; assistanceReadonly?: boolean }) {
  const [open, setOpen] = useState(false)
  const { t } = useTranslation()
  const displayLabel = label || t('common.more')
  return <Dropdown open={open} onOpenChange={setOpen} label={displayLabel} onSelect={onSelect} minWidth={0}
    items={items.map(item => ({ ...item, disabled: item.disabled || (assistanceReadonly && !!item.mutates), danger: item.tone === 'danger', warning: item.tone === 'warning' }))}
    trigger={props => <button {...props} type="button"
      className={cx('table-action table-action-neutral', open && 'table-action-active', className)}>
      <Icon name="more" size="sm" /><span className="text-xs">{displayLabel}</span>
    </button>} />
}
