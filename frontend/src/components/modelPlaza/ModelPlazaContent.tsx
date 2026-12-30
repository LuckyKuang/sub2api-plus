/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type { PlazaOffer } from './pricing'
import type { ModelPlazaGroup, ModelPlazaResponse, PlazaModel } from '@/api/modelPlaza'
import { useAuthStore } from '@/stores/auth'
import type { CatalogLayout } from '@/types'
import { Icon } from '@/components/common/Icon'
import PlazaFilterBar from './PlazaFilterBar'
import PlazaModelCard from './PlazaModelCard'
import PlazaGroupSection from './PlazaGroupSection'
import PlazaModelDetail from './PlazaModelDetail'
import './ModelPlazaContent.css'

interface Props {
  response: ModelPlazaResponse | null
  loading: boolean
  error?: boolean
  layout?: CatalogLayout
  /** 后台内嵌形态(AppLayout 内):隐藏页头。 */
  embedded?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ModelPlazaContent(props: Props) {
  const { t } = useTranslation()
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)

  const [selectedPlatform, setSelectedPlatform] = useState<string>('all')
  const [selectedGroupId, setSelectedGroupId] = useState<number | 'all'>('all')
  const [selectedRate, setSelectedRate] = useState<number | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedView, setSelectedView] = useState<'cards' | 'table'>('cards')
  const [selection, setSelection] = useState<{ key: string; groupId: number } | null>(null)

  const canSwitchLayout = props.layout === 'both'
  const view = canSwitchLayout ? selectedView : (props.layout === 'list' ? 'table' : 'cards')

  useEffect(() => {
    setSelectedView('cards')
  }, [props.layout])

  const filtered = !!searchQuery.trim() || selectedGroupId !== 'all'
    || selectedPlatform !== 'all' || selectedRate !== 'all'

  function clearFilters() {
    setSearchQuery('')
    setSelectedGroupId('all')
    setSelectedPlatform('all')
    setSelectedRate('all')
  }

  const descriptionHtml = (() => {
    const md = props.response?.description?.trim()
    if (!md) return ''
    return DOMPurify.sanitize(marked.parse(md) as string)
  })()

  /** 生效倍率 = 用户专属倍率 ?? 分组默认倍率。 */
  function effectiveRate(g: ModelPlazaGroup): number {
    return g.user_rate_multiplier ?? g.rate_multiplier
  }

  const groups = [...(props.response?.groups ?? [])].sort(
    (a, b) => effectiveRate(a) - effectiveRate(b) || a.name.localeCompare(b.name) || a.id - b.id
  )

  const platforms = [...new Set(groups.map((g) => g.platform).filter(Boolean))].sort()

  const groupOptions = groups.map((g) => ({
    id: g.id,
    name: g.name,
    platform: g.platform,
    rate: effectiveRate(g)
  }))

  /** 全量生效倍率;当前组合下不可用的项由 FilterBar 置灰而非隐藏。 */
  const rates = [...new Set(groups.map(effectiveRate))].sort((a, b) => a - b)

  const matchingGroups = groups.filter(g =>
    (selectedPlatform === 'all' || g.platform === selectedPlatform) &&
    (selectedGroupId === 'all' || g.id === selectedGroupId) &&
    (selectedRate === 'all' || effectiveRate(g) === selectedRate)
  )

  const query = searchQuery.trim().toLowerCase()
  const matchesSearch = (model: PlazaModel) => model.name.toLowerCase().includes(query)
  const filteredGroups = matchingGroups
    .map(group => query ? { ...group, models: group.models.filter(m => matchesSearch(m)) } : group)
    .filter(group => group.models.length > 0)

  const modelKey = (model: PlazaModel) => JSON.stringify([model.platform, model.name])

  const offersByModel = (() => {
    const offers = new Map<string, PlazaOffer[]>()
    for (const group of groups) {
      for (const model of group.models) {
        const key = modelKey(model)
        const existing = offers.get(key)
        if (existing) existing.push({ group, model })
        else offers.set(key, [{ group, model }])
      }
    }
    return offers
  })()

  const cards = (() => {
    const allowed = new Set(matchingGroups.map(group => group.id))
    const result = []
    for (const [key, offers] of offersByModel) {
      const first = offers.find(offer => allowed.has(offer.group.id))
      if (first && matchesSearch(first.model)) result.push({ ...first, key, groupCount: offers.length })
    }
    return result
  })()

  function setView(mode: 'cards' | 'table') {
    if (canSwitchLayout) setSelectedView(mode)
  }

  function openModel(group: ModelPlazaGroup, model: PlazaModel) {
    setSelection({ key: modelKey(model), groupId: group.id })
  }

  const selectedOffers = selection ? offersByModel.get(selection.key) ?? [] : []
  const activeOffer = selectedOffers.find(offer => offer.group.id === selection?.groupId)

  // A refresh can remove a group, change its effective rate or replace its translated label.
  const previousResponse = useRef(props.response)
  useEffect(() => {
    if (props.response === previousResponse.current) return
    previousResponse.current = props.response
    const group = groups.find(g => g.id === selectedGroupId)
    let nextGroupId = selectedGroupId
    let nextPlatform = selectedPlatform
    let nextRate = selectedRate
    if (!group) nextGroupId = 'all'
    const available = group ? [group] : groups
    if (!available.some(g => g.platform === nextPlatform)) nextPlatform = 'all'
    if (!available.some(g => (nextPlatform === 'all' || g.platform === nextPlatform)
      && effectiveRate(g) === nextRate)) nextRate = 'all'
    if (nextGroupId !== selectedGroupId) setSelectedGroupId(nextGroupId)
    if (nextPlatform !== selectedPlatform) setSelectedPlatform(nextPlatform)
    if (nextRate !== selectedRate) setSelectedRate(nextRate)
    if (!activeOffer) setSelection(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.response])

  return (
    <>
      <div className={cls("flex min-w-0 flex-col gap-[var(--shell-gap)]", props.className)}>
        {!props.embedded ? <div className="card px-4 py-3.5 sm:px-5">
          <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">{t('modelPlaza.title')}</h1>
          <p className="mt-1 text-[13px] surface-muted">{t('modelPlaza.description')}</p>
        </div> : null}
        {!isAuthenticated ? <p className={cls("card flex items-center gap-1.5 px-4 py-2 text-xs surface-muted", { 'workspace-shell': props.embedded })}>
          <Icon className="h-3.5 w-3.5" name="infoCircle" size="xs" />
          {" "}
          {t('modelPlaza.anonymousHint')}
        </p> : null}
        {props.loading ? <div className={cls("card flex min-h-[200px] items-center justify-center", { 'workspace-shell': props.embedded })}>
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-600/25 border-t-primary-600 dark:border-primary-400/25 dark:border-t-primary-400"></div>
        </div> : props.error ? <div className={cls("card border-red-200 px-4 py-6 text-center text-sm text-red-600 dark:border-red-500/30 dark:text-red-300", { 'workspace-shell': props.embedded })}>{t('modelPlaza.loadFailed')}</div> : <Fragment><PlazaFilterBar className={cls({ 'workspace-shell': props.embedded })}
          platforms={platforms}
          groups={groupOptions}
          rates={rates}
          platform={selectedPlatform}
          groupId={selectedGroupId}
          rate={selectedRate}
          search={searchQuery}
          view={view}
          showViewSwitch={canSwitchLayout}
          onUpdatePlatform={($event: any) => setSelectedPlatform($event)}
          onUpdateGroupId={($event: any) => setSelectedGroupId($event)}
          onUpdateRate={($event: any) => setSelectedRate($event)}
          onUpdateSearch={($event: any) => setSearchQuery($event)}
          onUpdateView={setView} />{descriptionHtml ? <details className="plaza-notes">
            <summary>{t('modelPlaza.catalog.pricingNotes')}</summary>
            <div className="plaza-description mt-2 text-sm" dangerouslySetInnerHTML={{ __html: descriptionHtml }}></div>
          </details> : null}{cards.length ? <section className="space-y-3" aria-label={t('modelPlaza.title')}>
            <h2 className="flex flex-wrap items-baseline gap-x-2" aria-live="polite" aria-atomic="true">
              <span className="text-base font-semibold">{t('modelPlaza.catalog.models', { count: cards.length })}</span>
              <span className="text-sm font-normal surface-muted">{t('modelPlaza.catalog.groups', { count: filteredGroups.length })}</span>
            </h2>
            {view === 'cards' ? <div className="plaza-grid">
              {cards.map((card) => (<PlazaModelCard group={card.group}
                model={card.model}
                groupCount={card.groupCount}
                onOpen={() => openModel(card.group, card.model)}
                key={card.key} />))}
            </div> : <div className="flex flex-col gap-[var(--shell-gap)]">
              {filteredGroups.map((group) => (<PlazaGroupSection group={group} onOpen={($event: PlazaModel) => openModel(group, $event)} key={group.id} />))}
            </div>}
          </section> : <div className={cls("card flex flex-col items-center gap-3 px-5 py-10 text-center text-sm surface-muted", { 'workspace-shell': props.embedded })}>
            <Icon name="search" size="lg" aria-hidden="true" />
            <p role="status">{filtered ? t('modelPlaza.noSearchResult') : t('modelPlaza.empty')}</p>
            {filtered ? <button className="btn btn-secondary" type="button" onClick={clearFilters}>{t('modelPlaza.catalog.reset')}</button> : null}
          </div>}</Fragment>}
        {activeOffer && !props.error ? <PlazaModelDetail show={true}
          group={activeOffer.group}
          model={activeOffer.model}
          offers={selectedOffers}
          onClose={() => { setSelection(null) }} /> : null}
      </div>
    </>
  )
}
