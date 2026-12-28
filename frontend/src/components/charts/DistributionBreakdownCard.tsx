import { Fragment, type ElementType, type ReactNode } from 'react'

export interface DistributionMetricItem {
  label: string
  value: string
  tone?: 'actual' | 'account' | 'standard'
}

/** Port of components/charts/DistributionBreakdownCard.vue. */
export function DistributionBreakdownCard({
  color, title, tooltip = '', rank = '', primaryValue, primaryIsCost = false, shareLabel = null, sharePercent = 0,
  clickable = false, expanded = false, showChevron = false, requestsLabel, requestsValue, metrics = [], titleTestId, onSelect, expandedContent,
}: {
  color: string
  title: string
  tooltip?: string
  rank?: string
  primaryValue: string
  primaryIsCost?: boolean
  shareLabel?: string | null
  sharePercent?: number
  clickable?: boolean
  expanded?: boolean
  showChevron?: boolean
  requestsLabel: string
  requestsValue: string
  metrics?: DistributionMetricItem[]
  titleTestId?: string
  onSelect?: () => void
  expandedContent?: ReactNode
}) {
  const numeric = Number(sharePercent)
  const barWidth = !Number.isFinite(numeric) || numeric <= 0 ? 0 : Math.min(100, Math.max(1.5, numeric))
  const Main: ElementType = clickable ? 'button' : 'div'
  return <div className={'dist-card' + (clickable ? ' is-clickable' : '') + (expanded ? ' is-expanded' : '')} data-testid="distribution-card">
    <Main type={clickable ? 'button' : undefined} aria-expanded={clickable && showChevron ? expanded : undefined}
      className="dist-card-main" data-testid="distribution-card-trigger" onClick={() => { if (clickable) onSelect?.() }}>
      <div className="dist-card-top">
        <div className="dist-card-ident">
          <span className="dist-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
          {rank && <span className="dist-rank">{rank}</span>}
          <span className="dist-name" title={tooltip || title} data-testid={titleTestId}>{title}</span>
        </div>
        <div className="dist-card-primary">
          <span className={'dist-primary-val' + (primaryIsCost ? ' is-cost' : '')}>{primaryValue}</span>
          {shareLabel && <span className="dist-share-pill">{shareLabel}</span>}
          {clickable && showChevron && <svg className="dist-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
          </svg>}
        </div>
      </div>
      <div className="dist-bar-track" aria-hidden="true">
        <div className="dist-bar-fill" style={{ width: `${barWidth}%`, backgroundColor: color }} />
      </div>
      <div className="dist-card-meta">
        <span className="dist-metric">
          <span className="dist-metric-label">{requestsLabel}</span>
          <span className="dist-metric-val">{requestsValue}</span>
        </span>
        {metrics.length > 0 && <div className="dist-meta-group">
          {metrics.map((metric, index) => <Fragment key={`${metric.label}-${index}`}>
            {index > 0 && <span className="dist-meta-sep" aria-hidden="true">·</span>}
            <span className="dist-metric">
              <span className="dist-metric-label">{metric.label}</span>
              <span className={'dist-metric-val' + (metric.tone === 'actual' ? ' is-actual' : '') + (metric.tone === 'account' ? ' is-account' : '') + (metric.tone === 'standard' ? ' is-standard' : '')}>{metric.value}</span>
            </span>
          </Fragment>)}
        </div>}
      </div>
    </Main>
    {expandedContent}
  </div>
}
