import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import { Icon } from '@/components/common/Icon'
import StatusSettingsPanel from '@/features/channel-monitor-v3/StatusSettingsPanel'
import MonitorSettingsPanel from '@/features/channel-monitor-v2/MonitorSettingsPanel'
import LegacyMonitorList from './LegacyMonitorList'
import { getChannelMonitorMode, isChannelMonitorActiveProbeEnabled, isChannelMonitorV1Mode } from '@/utils/featureFlags'

type MonitorTab = 'v3' | 'v2' | 'legacy'

/** Port of views/admin/ChannelMonitorView.vue shell. */
export default function ChannelMonitorPage() {
  const { t } = useTranslation()
  const initialMode = getChannelMonitorMode()
  const [tab, setTab] = useState<MonitorTab>(initialMode === 'v1' ? 'legacy' : initialMode as MonitorTab)
  const isV1Mode = isChannelMonitorV1Mode()
  const activeProbesEnabled = isChannelMonitorActiveProbeEnabled()
  const tabs: { value: MonitorTab; label: string }[] = [
    { value: 'v3', label: t('channelMonitorV3.modeV3') },
    { value: 'v2', label: t('channelMonitorV2.admin.tabV2') },
    { value: 'legacy', label: activeProbesEnabled ? t('channelMonitorV2.admin.tabV1Active') : t('channelMonitorV2.admin.tabV1History') },
  ]
  const description = getChannelMonitorMode() === 'v3'
    ? t('channelMonitorV3.modeV3Hint')
    : isV1Mode ? t('channelMonitorV2.admin.descriptionV1') : t('channelMonitorV2.admin.descriptionV2')
  return <div className="workspace-page">
    <header className="workspace-fixed glass-surface page-header mb-0 p-5 sm:p-6">
      <h1 className="page-title flex items-center gap-2 text-xl font-black text-gray-900 dark:text-white">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50/[0.15] text-blue-500 dark:bg-blue-900/30 dark:text-blue-400">
          <Icon name="chart" size="sm" />
        </span>
        {t('admin.channelMonitor.title')}
      </h1>
      <p className="page-description mt-1.5 text-xs surface-muted">{description}</p>
      <div className="mt-4 w-full">
        <WorkspaceTabs embedded value={tab} tabs={tabs} label={t('channelMonitorV2.admin.tabAria')} onChange={value => setTab(value as MonitorTab)} />
      </div>
    </header>
    <div className={'workspace-shell ' + (tab === 'legacy' ? 'workspace-body' : 'workspace-scroll')} data-test="monitor-settings-scroll">
      {tab === 'v3' ? <StatusSettingsPanel className="workspace-shell" /> : null}
      {tab === 'v2' ? <MonitorSettingsPanel /> : null}
      {tab === 'legacy' ? <LegacyMonitorList /> : null}
    </div>
  </div>
}
