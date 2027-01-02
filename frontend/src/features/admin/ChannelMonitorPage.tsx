import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceTabs } from '@/components/common/WorkspaceTabs'
import StatusSettingsPanel from '@/features/channel-monitor-v3/StatusSettingsPanel'
import MonitorSettingsPanel from '@/features/channel-monitor-v2/MonitorSettingsPanel'
import LegacyMonitorList from './LegacyMonitorList'
import { getChannelMonitorMode, isChannelMonitorActiveProbeEnabled } from '@/utils/featureFlags'

type MonitorTab = 'v3' | 'v2' | 'legacy'

export default function ChannelMonitorPage() {
  const { t } = useTranslation()
  const initialMode = getChannelMonitorMode()
  const [tab, setTab] = useState<MonitorTab>(initialMode === 'v1' ? 'legacy' : initialMode as MonitorTab)
  const activeProbesEnabled = isChannelMonitorActiveProbeEnabled()
  const tabs: { value: MonitorTab; label: string }[] = [
    { value: 'v3', label: t('channelMonitorV3.modeV3') },
    { value: 'v2', label: t('channelMonitorV2.admin.tabV2') },
    { value: 'legacy', label: activeProbesEnabled ? t('channelMonitorV2.admin.tabV1Active') : t('channelMonitorV2.admin.tabV1History') },
  ]
  return <div className="workspace-page">
    <header className="workspace-fixed card page-head-card tone-indigo">
      <div className="min-w-0 w-full">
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
