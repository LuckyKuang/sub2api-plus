import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchBatch, getEntry } from '@/utils/ipGeoLookup'

interface Props {
  ips: Array<string | null | undefined>
  inline?: boolean
  showWhenEmpty?: boolean
  onFailed?: () => void
}

/** Port of components/common/IpGeoBatchToolbar.vue */
export function IpGeoBatchToolbar({ ips, inline, showWhenEmpty, onFailed }: Props) {
  const { t } = useTranslation()
  const [, refresh] = useState(0)
  const [loading, setLoading] = useState(false)
  const uniqueIps = Array.from(new Set(ips.filter((ip): ip is string => Boolean(ip))))
  const pendingCount = uniqueIps.filter(ip => {
    const status = getEntry(ip).status
    return status === 'idle' || status === 'error'
  }).length
  if (!(showWhenEmpty || uniqueIps.length > 0)) return null
  const run = async () => {
    setLoading(true)
    try {
      const ok = await fetchBatch(uniqueIps)
      if (!ok) onFailed?.()
    } finally {
      setLoading(false)
      refresh(value => value + 1)
    }
  }
  return <div className={'flex min-w-0 flex-wrap items-center justify-end gap-2' + (!inline ? ' shrink-0 border-b border-[var(--surface-edge)] px-4 py-2' : '')} data-testid="ip-geo-batch-toolbar">
    {pendingCount > 0 && <span className="text-xs surface-muted">{t('usage.ipGeo.pending', { count: pendingCount })}</span>}
    <button type="button"
      className={inline
        ? 'btn btn-secondary h-[var(--control-height)] text-xs'
        : 'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-primary-600 transition-colors hover:bg-primary-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-primary-400 dark:hover:bg-primary-900/30 surface-control'}
      disabled={loading || pendingCount === 0} onClick={() => void run()}>
      {loading ? t('usage.ipGeo.batchFetching') : t('usage.ipGeo.batchFetch')}
    </button>
  </div>
}

export default IpGeoBatchToolbar
