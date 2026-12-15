/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/modelPlaza/ModelPlazaContent.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type { PlazaOffer } from './pricing'
import type { ModelPlazaGroup, ModelPlazaResponse, PlazaModel } from '@/api/modelPlaza'
import { useAuthStore } from '@/lib/vueCompatServices'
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
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const authStore = useAuthStore()
    const isAuthenticated = computed(() => authStore.isAuthenticated)

    const selectedPlatform = ref<string>('all')
    const selectedGroupId = ref<number | 'all'>('all')
    const selectedRate = ref<number | 'all'>('all')
    const searchQuery = ref('')
    const selectedView = ref<'cards' | 'table'>('cards')
    const canSwitchLayout = computed(() => props.layout === 'both')
    const view = computed(() => {
      if (canSwitchLayout.value) return selectedView.value
      return props.layout === 'list' ? 'table' : 'cards'
    })
    watch(() => props.layout, () => {
      selectedView.value = 'cards'
    }, { flush: 'sync' })

    function setView(mode: 'cards' | 'table') {
      if (canSwitchLayout.value) selectedView.value = mode
    }

    const selection = ref<{ key: string; groupId: number } | null>(null)

    const filtered = computed(() => !!searchQuery.value.trim() || selectedGroupId.value !== 'all'
      || selectedPlatform.value !== 'all' || selectedRate.value !== 'all')

    function clearFilters() {
      searchQuery.value = ''
      selectedGroupId.value = 'all'
      selectedPlatform.value = 'all'
      selectedRate.value = 'all'
    }

    const descriptionHtml = computed(() => {
      const md = props.response?.description?.trim()
      if (!md) return ''
      return DOMPurify.sanitize(marked.parse(md) as string)
    })

    /** 生效倍率 = 用户专属倍率 ?? 分组默认倍率。 */
    function effectiveRate(g: ModelPlazaGroup): number {
      return g.user_rate_multiplier ?? g.rate_multiplier
    }

    const groups = computed(() => [...(props.response?.groups ?? [])].sort(
      (a, b) => effectiveRate(a) - effectiveRate(b) || a.name.localeCompare(b.name) || a.id - b.id
    ))

    const platforms = computed(() =>
      [...new Set(groups.value.map((g) => g.platform).filter(Boolean))].sort()
    )

    const groupOptions = computed(() =>
      groups.value.map((g) => ({
        id: g.id,
        name: g.name,
        platform: g.platform,
        rate: effectiveRate(g)
      }))
    )

    /** 全量生效倍率;当前组合下不可用的项由 FilterBar 置灰而非隐藏。 */
    const rates = computed(() =>
      [...new Set(groups.value.map(effectiveRate))].sort((a, b) => a - b)
    )

    const matchingGroups = computed(() => groups.value.filter(g =>
      (selectedPlatform.value === 'all' || g.platform === selectedPlatform.value) &&
      (selectedGroupId.value === 'all' || g.id === selectedGroupId.value) &&
      (selectedRate.value === 'all' || effectiveRate(g) === selectedRate.value)
    ))

    const query = computed(() => searchQuery.value.trim().toLowerCase())
    const filteredGroups = computed(() => matchingGroups.value
      .map(group => query.value ? { ...group, models: group.models.filter(m => matchesSearch(m)) } : group)
      .filter(group => group.models.length > 0))

    function matchesSearch(model: PlazaModel) {
      return model.name.toLowerCase().includes(query.value)
    }

    function modelKey(model: PlazaModel) {
      return JSON.stringify([model.platform, model.name])
    }

    const offersByModel = computed(() => {
      const offers = new Map<string, PlazaOffer[]>()
      for (const group of groups.value) {
        for (const model of group.models) {
          const key = modelKey(model)
          const existing = offers.get(key)
          if (existing) existing.push({ group, model })
          else offers.set(key, [{ group, model }])
        }
      }
      return offers
    })

    const cards = computed(() => {
      const allowed = new Set(matchingGroups.value.map(group => group.id))
      const result = []
      for (const [key, offers] of offersByModel.value) {
        const first = offers.find(offer => allowed.has(offer.group.id))
        if (first && matchesSearch(first.model)) result.push({ ...first, key, groupCount: offers.length })
      }
      return result
    })

    function openModel(group: ModelPlazaGroup, model: PlazaModel) {
      selection.value = { key: modelKey(model), groupId: group.id }
    }

    const selectedOffers = computed(() => selection.value ? offersByModel.value.get(selection.value.key) ?? [] : [])
    const activeOffer = computed(() => selectedOffers.value.find(offer => offer.group.id === selection.value?.groupId))

    // A refresh can remove a group, change its effective rate or replace its translated label.
    watch(groups, (list) => {
      const group = list.find(g => g.id === selectedGroupId.value)
      if (!group) selectedGroupId.value = 'all'
      const available = group ? [group] : list
      if (!available.some(g => g.platform === selectedPlatform.value)) selectedPlatform.value = 'all'
      if (!available.some(g => (selectedPlatform.value === 'all' || g.platform === selectedPlatform.value)
        && effectiveRate(g) === selectedRate.value)) selectedRate.value = 'all'
      if (!activeOffer.value) selection.value = null
    })

    return { t, setView, openModel, clearFilters, isAuthenticated, platforms, groupOptions, rates, selectedPlatform, selectedGroupId, selectedRate, searchQuery, view, canSwitchLayout, descriptionHtml, cards, filteredGroups, filtered, activeOffer, selectedOffers, selection }
  }, props)
  const { t, setView, openModel, clearFilters, isAuthenticated, platforms, groupOptions, rates, selectedPlatform, selectedGroupId, selectedRate, searchQuery, view, canSwitchLayout, descriptionHtml, cards, filteredGroups, filtered, activeOffer, selectedOffers, selection } = $s
  return (
    <>
      <div className={cls("flex min-w-0 flex-col gap-[var(--shell-gap)]", props.className)}>
              {!props.embedded ? <div className="card px-4 py-3.5 sm:px-5">
                  <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">{t('modelPlaza.title')}</h1>
                  <p className="mt-1 text-[13px] surface-muted">{t('modelPlaza.description')}</p>
                </div> : null}
              {!isAuthenticated.value ? <p className={cls("card flex items-center gap-1.5 px-4 py-2 text-xs surface-muted", { 'workspace-shell': props.embedded })}>
                  <Icon className="h-3.5 w-3.5" name="infoCircle" size="xs" />
                  {" "}
                  {t('modelPlaza.anonymousHint')}
                </p> : null}
              {props.loading ? <div className={cls("card flex min-h-[200px] items-center justify-center", { 'workspace-shell': props.embedded })}>
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-600/25 border-t-primary-600 dark:border-primary-400/25 dark:border-t-primary-400"></div>
                </div> : props.error ? <div className={cls("card border-red-200 px-4 py-6 text-center text-sm text-red-600 dark:border-red-500/30 dark:text-red-300", { 'workspace-shell': props.embedded })}>{t('modelPlaza.loadFailed')}</div> : <Fragment><PlazaFilterBar className={cls({ 'workspace-shell': props.embedded })}
                    platforms={platforms.value}
                    groups={groupOptions.value}
                    rates={rates.value}
                    platform={selectedPlatform.value}
                    groupId={selectedGroupId.value}
                    rate={selectedRate.value}
                    search={searchQuery.value}
                    view={view.value}
                    showViewSwitch={canSwitchLayout.value}
                    onUpdatePlatform={($event: any) => selectedPlatform.value = $event}
                    onUpdateGroupId={($event: any) => selectedGroupId.value = $event}
                    onUpdateRate={($event: any) => selectedRate.value = $event}
                    onUpdateSearch={($event: any) => searchQuery.value = $event}
                    onUpdateView={setView} />{descriptionHtml.value ? <details className="plaza-notes">
                      <summary>{t('modelPlaza.catalog.pricingNotes')}</summary>
                      <div className="plaza-description mt-2 text-sm" dangerouslySetInnerHTML={{ __html: descriptionHtml.value }}></div>
                    </details> : null}{cards.value.length ? <section className="space-y-3" aria-label={t('modelPlaza.title')}>
                      <h2 className="flex flex-wrap items-baseline gap-x-2" aria-live="polite" aria-atomic="true">
                        <span className="text-base font-semibold">{t('modelPlaza.catalog.models', cards.value.length)}</span>
                        <span className="text-sm font-normal surface-muted">{t('modelPlaza.catalog.groups', filteredGroups.value.length)}</span>
                      </h2>
                      {view.value === 'cards' ? <div className="plaza-grid">
                          {vFor(cards.value, (card) => (<PlazaModelCard group={card.group}
                              model={card.model}
                              groupCount={card.groupCount}
                              onOpen={($event: any) => openModel(card.group, card.model)}
                              key={card.key} />))}
                        </div> : <div className="flex flex-col gap-[var(--shell-gap)]">
                          {vFor(filteredGroups.value, (group) => (<PlazaGroupSection group={group} onOpen={($event: any) => openModel(group, $event)} key={group.id} />))}
                        </div>}
                    </section> : <div className={cls("card flex flex-col items-center gap-3 px-5 py-10 text-center text-sm surface-muted", { 'workspace-shell': props.embedded })}>
                      <Icon name="search" size="lg" aria-hidden="true" />
                      <p role="status">{filtered.value ? t('modelPlaza.noSearchResult') : t('modelPlaza.empty')}</p>
                      {filtered.value ? <button className="btn btn-secondary" type="button" onClick={clearFilters}>{t('modelPlaza.catalog.reset')}</button> : null}
                    </div>}</Fragment>}
              {activeOffer.value && !props.error ? <PlazaModelDetail show={true}
                  group={activeOffer.value.group}
                  model={activeOffer.value.model}
                  offers={selectedOffers.value}
                  onClose={($event: any) => selection.value = null} /> : null}
            </div>
    </>
  )
}
