import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { EndpointStat, GroupStat } from '@/types'
import { GroupDistributionChart } from './GroupDistributionChart'
import { EndpointDistributionChart, type EndpointSource } from './EndpointDistributionChart'

type DistributionView = 'group' | 'endpoint'
type DistributionMetric = 'tokens' | 'actual_cost'

/** Port of components/charts/GroupEndpointDistributionCard.vue. */
export function GroupEndpointDistributionCard({
  workspace = false, groupStats, inboundEndpointStats = [], upstreamEndpointStats = [], endpointPathStats = [], groupLoading = false, endpointLoading = false, startDate, endDate,
}: {
  workspace?: boolean
  groupStats: GroupStat[]
  inboundEndpointStats?: EndpointStat[]
  upstreamEndpointStats?: EndpointStat[]
  endpointPathStats?: EndpointStat[]
  groupLoading?: boolean
  endpointLoading?: boolean
  startDate?: string
  endDate?: string
}) {
  const { t } = useTranslation()
  const [activeView, setActiveView] = useState<DistributionView>('group')
  const [groupMetric, setGroupMetric] = useState<DistributionMetric>('tokens')
  const [endpointMetric, setEndpointMetric] = useState<DistributionMetric>('tokens')
  const [endpointSource, setEndpointSource] = useState<EndpointSource>('inbound')
  const activeMetric = activeView === 'group' ? groupMetric : endpointMetric
  const setActiveMetric = (metric: DistributionMetric) => activeView === 'group' ? setGroupMetric(metric) : setEndpointMetric(metric)
  const sources = [['inbound', 'usage.inbound'], ['upstream', 'usage.upstream'], ['path', 'usage.path']] as const
  const metrics = [['tokens', 'admin.dashboard.metricTokens'], ['actual_cost', 'admin.dashboard.metricActualCost']] as const
  const views = [['group', 'admin.dashboard.viewGroupDistribution'], ['endpoint', 'admin.dashboard.viewEndpointDistribution']] as const

  return <div className={'card p-4' + (workspace ? ' chart-workspace dist-workspace-card' : '')} data-testid="group-endpoint-distribution-card">
    <div className="dist-header mb-4 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
        {activeView === 'group' ? t('admin.dashboard.groupDistribution') : t('usage.endpointDistribution')}
      </h3>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {activeView === 'endpoint' && <div className="segmented-control">
          {sources.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={endpointSource === value} onClick={() => setEndpointSource(value)}>{t(key)}</button>)}
        </div>}
        <div className="segmented-control">
          {metrics.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={activeMetric === value} onClick={() => setActiveMetric(value)}>{t(key)}</button>)}
        </div>
        <div className="segmented-control">
          {views.map(([value, key]) => <button key={value} type="button" className="segmented-option" aria-pressed={activeView === value} onClick={() => setActiveView(value)}>{t(key)}</button>)}
        </div>
      </div>
    </div>
    {activeView === 'group'
      ? <GroupDistributionChart embedded groupStats={groupStats} loading={groupLoading} metric={groupMetric} startDate={startDate} endDate={endDate} />
      : <EndpointDistributionChart embedded endpointStats={inboundEndpointStats} upstreamEndpointStats={upstreamEndpointStats} endpointPathStats={endpointPathStats}
        loading={endpointLoading} source={endpointSource} metric={endpointMetric} startDate={startDate} endDate={endDate} />}
  </div>
}
