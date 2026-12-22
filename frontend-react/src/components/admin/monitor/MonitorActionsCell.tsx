/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorActionsCell.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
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
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const outsideWindow = computed(() => {
      const time = props.systemTime
      if (!props.row.daily_window || !time) return false
      const [start = '', end = ''] = props.row.daily_window.split('-')
      return start < end ? time < start || time >= end : time < start && time >= end
    })
    const runDisabled = computed(() => props.running || props.probesEnabled === false || outsideWindow.value)
    const runTitle = computed(() => {
      if (props.running) return t('admin.channelMonitor.running')
      if (props.probesEnabled === false) return t('admin.channelMonitor.probesDisabledHint')
      if (outsideWindow.value) return t('admin.channelMonitor.outsideWindow')
      return t('admin.channelMonitor.runNow')
    })

    const duplicateTitle = computed(() => {
      if (props.row.api_key_decrypt_failed) return t('admin.channelMonitor.duplicateKeyUnavailable')
      if (props.duplicating) return t('admin.channelMonitor.duplicating')
      return t('admin.channelMonitor.duplicate')
    })

    // Run now and Edit stay visible; the rest live in one "more" menu.
    const menuItems = computed<ActionMenuItem[]>(() => [
      {
        key: 'duplicate',
        label: props.duplicating ? t('admin.channelMonitor.duplicating') : t('admin.channelMonitor.duplicate'),
        icon: 'copy',
        disabled: props.duplicating || Boolean(props.row.api_key_decrypt_failed),
        title: duplicateTitle.value,
      },
      { key: 'delete', label: t('common.delete'), icon: 'trash', tone: 'danger' },
    ])

    function handleSelect(action: string) {
      if (action === 'duplicate') emit('duplicate', props.row)
      else if (action === 'delete') emit('delete', props.row)
    }

    return { t, handleSelect, runTitle, runDisabled, menuItems }
  }, props)
  const { t, handleSelect, runTitle, runDisabled, menuItems } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <div className={cls("table-actions", props.className)}>
              <span className={cls(runDisabled.value ? 'cursor-not-allowed' : '')} title={runTitle.value}>
                <button className="table-action disabled:pointer-events-none"
                  data-testid="monitor-run"
                  title={runTitle.value}
                  onClick={() => $emit('run', props.row)}
                  disabled={runDisabled.value}>
                  <Icon className={cls(props.running ? 'animate-spin' : '')} name="refresh" size="sm" />
                  <span className="text-xs">{t(props.running ? 'admin.channelMonitor.running' : 'admin.channelMonitor.runNow')}</span>
                </button>
              </span>
              <button className="table-action" onClick={() => $emit('edit', props.row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
              <ActionMenu items={menuItems.value} onSelect={handleSelect} />
            </div>
    </>
  )
}
