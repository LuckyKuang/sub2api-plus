/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorActionsCell.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import { Icon } from '@/components/common/Icon'
import { ActionMenu } from '@/components/common/ActionMenu'

interface Props {
  row: ChannelMonitor
  running: boolean
  probesEnabled?: boolean
  duplicating: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorActionsCell(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const runTitle = computed(() => {
      if (props.running) return t('admin.channelMonitor.running')
      if (props.probesEnabled === false) return t('admin.channelMonitor.probesDisabledHint')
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

    return { t, handleSelect, runTitle, menuItems }
  }, props)
  const { t, handleSelect, runTitle, menuItems } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <div className={cls("table-actions", props.className)}>
              <span className={cls(props.running || props.probesEnabled === false ? 'cursor-not-allowed' : '')} title={runTitle.value}>
                <button className="table-action disabled:pointer-events-none"
                  data-testid="monitor-run"
                  title={runTitle.value}
                  onClick={($event: any) => $emit('run', props.row)}
                  disabled={props.running || props.probesEnabled === false}>
                  <Icon className={cls(props.running ? 'animate-spin' : '')} name="refresh" size="sm" />
                  <span className="text-xs">{t(props.running ? 'admin.channelMonitor.running' : 'admin.channelMonitor.runNow')}</span>
                </button>
              </span>
              <button className="table-action" onClick={($event: any) => $emit('edit', props.row)}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
              <ActionMenu items={menuItems.value} onSelect={handleSelect} />
            </div>
    </>
  )
}
