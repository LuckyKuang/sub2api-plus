import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { platformLabel } from '@/utils/platformColors'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'

interface Props {
  platforms: string[]
  groups: Array<{ id: number; name: string; platform: string; rate: number }>
  rates: number[]
  platform: string
  groupId: number | 'all'
  rate: number | 'all'
  search: string
  view: 'cards' | 'table'
  showViewSwitch: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const modes = [
  { value: 'cards', label: 'modelPlaza.filters.cards', icon: 'grid' },
  { value: 'table', label: 'modelPlaza.filters.table', icon: 'menu' }
] as const

export default function PlazaFilterBar(props: Props) {
  const uid = useId()
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const searchInput = useRef<HTMLInputElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const advancedFiltersId = uid + '-adv'
  const platformId = uid + '-platform'
  const rateId = uid + '-rate'

  const groupOptions = [
    { value: 'all', label: t('modelPlaza.filters.allGroups') },
    ...props.groups.map(g => ({
      value: g.id,
      label: g.name,
      disabled: (props.platform !== 'all' && g.platform !== props.platform)
        || (props.rate !== 'all' && g.rate !== props.rate)
    }))
  ]

  const platformOptions = [
    { value: 'all', label: t('modelPlaza.filters.all') },
    ...props.platforms.map(p => ({
      value: p,
      label: platformLabel(p),
      disabled: !props.groups.some(g => g.platform === p
        && (props.groupId === 'all' || g.id === props.groupId)
        && (props.rate === 'all' || g.rate === props.rate))
    }))
  ]

  const rateOptions = [
    { value: 'all', label: t('modelPlaza.filters.all') },
    ...props.rates.map(r => ({
      value: r,
      label: r + '×',
      disabled: !props.groups.some(g => g.rate === r
        && (props.groupId === 'all' || g.id === props.groupId)
        && (props.platform === 'all' || g.platform === props.platform))
    }))
  ]

  function clearSearch() {
    emit('update:search', '')
    searchInput.current?.focus()
  }

  return (
    <div className={cls("card card-compact plaza-filter-card p-3 sm:p-4", props.className)}>
      <div className="filter-bar">
        <div className="filter-field filter-field--search">
          <span className="input-label">{t('common.search')}</span>
          <div className="relative">
            <Icon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 surface-muted"
              name="search"
              size="sm"
              aria-hidden="true" />
            <input className={cls("input pl-9", { 'pr-8': props.search })}
              value={props.search}
              type="text"
              role="searchbox"
              enterKeyHint="search"
              aria-label={t('modelPlaza.filters.searchPlaceholder')}
              placeholder={t('modelPlaza.filters.searchPlaceholder')}
              onInput={($event: any) => emit('update:search', ($event.target as HTMLInputElement).value)}
              ref={searchInput} />
            {props.search ? <button className="absolute inset-y-0 right-0 flex items-center justify-center px-2.5 surface-muted"
              type="button"
              aria-label={t('common.clear')}
              onClick={clearSearch}><Icon name="x" size="xs" aria-hidden="true" /></button> : null}
          </div>
        </div>
        <div className="filter-pair lg:flex-1">
          <div className="filter-field">
            <span className="input-label">{t('modelPlaza.filters.groupLabel')}</span>
            <Select value={props.groupId}
              options={groupOptions}
              ariaLabel={t('modelPlaza.filters.groupLabel')}
              clearable={props.groupId !== 'all'}
              onChange={($event: any) => emit('update:groupId', typeof $event === 'number' ? $event : 'all')} />
          </div>
          <div className="filter-actions">
            <button className="btn btn-secondary"
              type="button"
              aria-expanded={expanded}
              aria-controls={advancedFiltersId}
              onClick={() => { setExpanded(!expanded) }}><Icon name="filter" size="sm" aria-hidden="true" />{" "}{t('common.filter')}</button>
            {props.showViewSwitch ? <div className="segmented-control h-[var(--control-height)]" role="group" aria-label={t('modelPlaza.filters.view')}>
              {modes.map(mode => (
                <button className="segmented-option"
                  type="button"
                  aria-pressed={props.view === mode.value}
                  aria-label={t(mode.label)}
                  title={t(mode.label)}
                  onClick={() => emit('update:view', mode.value)}
                  key={mode.value}>
                  <Icon name={mode.icon} size="sm" aria-hidden="true" />
                  <span className="hidden sm:inline">{t(mode.label)}</span>
                </button>
              ))}
            </div> : null}
          </div>
        </div>
      </div>
      <div className="filter-bar mt-3 border-t border-[var(--surface-edge)] pt-3"
        id={advancedFiltersId}
        style={{ display: expanded ? undefined : 'none' }}>
        <div className="filter-field">
          <label className="input-label" htmlFor={platformId}>{t('modelPlaza.filters.platformLabel')}</label>
          <Select id={platformId}
            value={props.platform}
            options={platformOptions}
            ariaLabel={t('modelPlaza.filters.platformLabel')}
            onChange={($event: any) => emit('update:platform', typeof $event === 'string' ? $event : 'all')} />
        </div>
        <div className="filter-field">
          <label className="input-label" htmlFor={rateId}>{t('modelPlaza.filters.rateLabel')}</label>
          <Select id={rateId}
            value={props.rate}
            options={rateOptions}
            ariaLabel={t('modelPlaza.filters.rateLabel')}
            onChange={($event: any) => emit('update:rate', typeof $event === 'number' ? $event : 'all')} />
        </div>
      </div>
      {props.platform !== 'all' || props.rate !== 'all' ? <div className="mt-3 flex flex-wrap gap-2">
        {props.platform !== 'all' ? <button className="btn btn-secondary btn-xs"
          type="button"
          aria-label={t('modelPlaza.filters.remove', { filter: platformLabel(props.platform) })}
          onClick={() => emit('update:platform', 'all')}>{platformLabel(props.platform)}{" "}<Icon name="x" size="xs" aria-hidden="true" /></button> : null}
        {props.rate !== 'all' ? <button className="btn btn-secondary btn-xs"
          type="button"
          aria-label={t('modelPlaza.filters.remove', { filter: props.rate + '×' })}
          onClick={() => emit('update:rate', 'all')}>{props.rate}{"× "}<Icon name="x" size="xs" aria-hidden="true" /></button> : null}
      </div> : null}
    </div>
  )
}
