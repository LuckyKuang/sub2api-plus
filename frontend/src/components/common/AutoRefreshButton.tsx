import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

const CHECK = 'M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z'
const REFRESH = 'M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h2.433a.75.75 0 000-1.5H4.598a.75.75 0 00-.75.75v3.634a.75.75 0 001.5 0v-2.033l.312.312a7 7 0 0011.712-3.138.75.75 0 00-1.449-.39zm-10.624-2.848a5.5 5.5 0 019.201-2.466l.312.311H11.768a.75.75 0 000 1.5h3.634a.75.75 0 00.75-.75V3.537a.75.75 0 00-1.5 0v2.034l-.312-.312A7 7 0 002.628 8.397a.75.75 0 001.449.39z'

function Check() {
  return <svg className="h-4 w-4 text-primary-500" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d={CHECK} clipRule="evenodd" /></svg>
}

/** Port of components/common/AutoRefreshButton.vue. */
export function AutoRefreshButton({ enabled, fetching, paused, intervalSeconds, countdown, intervals, intervalOnly, onEnabledChange, onIntervalChange }: {
  enabled: boolean
  fetching?: boolean
  paused?: boolean
  intervalSeconds: number
  countdown: number
  intervals: readonly number[]
  intervalOnly?: boolean
  onEnabledChange: (value: boolean) => void
  onIntervalChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [])
  const label = fetching ? t('inspection.updating') : paused && enabled ? t('inspection.paused') : enabled
    ? t('common.autoRefresh.countdown', { seconds: countdown })
    : intervalOnly ? t('common.autoRefresh.seconds', { n: intervalSeconds }) : t('common.autoRefresh.title')
  const item = 'flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm hover:surface-hover surface-control surface-muted'
  return <div className="relative" ref={root}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="btn btn-secondary btn-sm" title={t('common.autoRefresh.title')}>
      <svg className={'h-3.5 w-3.5' + (fetching ? ' animate-spin' : '')} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d={REFRESH} clipRule="evenodd" /></svg>
      <span>{label}</span>
    </button>
    {open && <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-[var(--surface-edge)] shadow-lg surface-panel">
      <div className="p-1.5">
        {!intervalOnly && <button type="button" aria-pressed={enabled} onClick={() => onEnabledChange(!enabled)} className={item}>
          <span>{t('common.autoRefresh.enable')}</span>{enabled && <Check />}
        </button>}
        {!intervalOnly && <div className="my-1 border-t border-[var(--surface-edge)]" />}
        {intervals.map(sec => <button key={sec} type="button" aria-pressed={intervalSeconds === sec} onClick={() => onIntervalChange(sec)} className={item}>
          <span>{t('common.autoRefresh.seconds', { n: sec })}</span>{intervalSeconds === sec && <Check />}
        </button>)}
      </div>
    </div>}
  </div>
}
