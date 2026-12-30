import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import { Icon } from '@/components/common/Icon'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'

interface Props {
  row: ChannelMonitor
  running: boolean
  probesEnabled?: boolean
  systemTime?: string
  duplicating: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorActionsCell(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()

  const outsideWindow = (() => {
    const time = props.systemTime
    if (!props.row.daily_window || !time) return false
    const [start = '', end = ''] = props.row.daily_window.split('-')
    return start < end ? time < start || time >= end : time < start && time >= end
  })()
  const runDisabled = props.running || props.probesEnabled === false || outsideWindow
  const runTitle = props.running ? t('admin.channelMonitor.running')
    : props.probesEnabled === false ? t('admin.channelMonitor.probesDisabledHint')
      : outsideWindow ? t('admin.channelMonitor.outsideWindow')
        : t('admin.channelMonitor.runNow')

  const duplicateTitle = props.row.api_key_decrypt_failed ? t('admin.channelMonitor.duplicateKeyUnavailable')
    : props.duplicating ? t('admin.channelMonitor.duplicating')
      : t('admin.channelMonitor.duplicate')

  // Run now and Edit stay visible; the rest live in one "more" menu.
  const menuItems: ActionMenuItem[] = [
    {
      key: 'duplicate',
      label: props.duplicating ? t('admin.channelMonitor.duplicating') : t('admin.channelMonitor.duplicate'),
      icon: 'copy',
      disabled: props.duplicating || Boolean(props.row.api_key_decrypt_failed),
      title: duplicateTitle,
    },
    { key: 'delete', label: t('common.delete'), icon: 'trash', tone: 'danger' },
  ]

  function handleSelect(action: string) {
    if (action === 'duplicate') emit('duplicate', props.row)
    else if (action === 'delete') emit('delete', props.row)
  }

  return (
    <div className={cls("table-actions", props.className)}>
      <span className={cls(runDisabled ? 'cursor-not-allowed' : '')} title={runTitle}>
        <button className="table-action disabled:pointer-events-none"
          data-testid="monitor-run"
          title={runTitle}
          onClick={() => emit('run', props.row)}
          disabled={runDisabled}>
          <Icon className={cls(props.running ? 'animate-spin' : '')} name="refresh" size="sm" />
          <span className="text-xs">{t(props.running ? 'admin.channelMonitor.running' : 'admin.channelMonitor.runNow')}</span>
        </button>
      </span>
      <button className="table-action" onClick={() => emit('edit', props.row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
      <ActionMenu items={menuItems} onSelect={handleSelect} />
    </div>
  )
}
