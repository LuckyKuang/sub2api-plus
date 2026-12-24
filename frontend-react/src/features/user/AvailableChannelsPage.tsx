/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key */
import './catalogPage.css'
// Ported 1:1 from frontend/src/views/user/AvailableChannelsView.vue
import { useSetup, ref, computed, watch, onUnmounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { catalogModels, type CatalogModel } from '@/components/channels/catalog'
import userChannelsAPI, { type ChannelCatalog } from '@/api/channels'
import type { CatalogLayout, CatalogView } from '@/types'
import { useAppStore as useReactAppStore, availableChannelsLayout } from '@/stores/app'
import { useAuthStore, useUserView } from '@/lib/vueCompatServices'
import { getLocale } from '@/i18n'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { availableChannelCatalogGeneration, cacheAvailableChannelCatalog, invalidateAvailableChannelCatalog, readAvailableChannelCatalog, sessionGeneration } from '@/utils/availableChannelCatalogCache'
import { extractApiErrorMessage } from '@/utils/apiError'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import CatalogModelList from '@/components/channels/CatalogModelList'
import CatalogModelCard from '@/components/channels/CatalogModelCard'
import CatalogPriceDetails from '@/components/channels/CatalogPriceDetails'

const liveLayout: { policy: CatalogLayout; view: CatalogView } = { policy: 'list', view: 'card' }

export default function AvailableChannelsPage({ className }: { className?: string } = {}) {
  liveLayout.policy = useReactAppStore(availableChannelsLayout)
  liveLayout.view = useReactAppStore(state => state.availableChannelsView)
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()
    const auth = useAuthStore()
    const app = useAppStore()
    const userView = useUserView()
    const SKELETON_COUNT = 9
    const supportVersion = ref(0)
    const cacheVersion = ref(0)
    const stopSupport = adminSupportContext.subscribe(() => { supportVersion.value += 1 })
    const stopCache = sessionGeneration.subscribe(() => { cacheVersion.value += 1 })

    const catalogIdentity = computed(() => {
      void supportVersion.value
      void cacheVersion.value
      const actorId = auth.user?.id
      const userId = userView.user?.id
      const support = adminSupportContext.value
      if (!auth.isAuthenticated || actorId == null || userId == null || (support && support.actorId !== actorId)) return null
      return JSON.stringify([availableChannelCatalogGeneration(), actorId, support ? userId : null])
    })

    // Re-reads follow the actor/support identity and the API locale, so a locale
    // switch re-queries instead of showing the previous language's group names.
    const catalogKey = computed(() => catalogIdentity.value === null ? null : JSON.stringify([catalogIdentity.value, getLocale()]))
    const emptyCatalog = (): ChannelCatalog => ({ groups: [], user_rate_status: 'not_requested' })
    const catalog = ref<ChannelCatalog>(emptyCatalog())
    const category = ref<'group' | 'composite'>('group')
    const platform = ref('')
    const search = ref('')
    const loading = ref(false)
    const error = ref('')
    const selectedKey = ref<string | null>(null)
    const selectedModel = ref<CatalogModel | null>(null)
    const detailLoading = ref(false)
    const canSwitchLayout = computed(() => liveLayout.policy === 'both')
    const activeLayout = computed<CatalogView>(() => liveLayout.policy === 'both' ? liveLayout.view : liveLayout.policy)
    const hasActiveFilters = computed(() => Boolean(search.value.trim() || platform.value))

    function setLayout(mode: CatalogView) {
      if (liveLayout.policy === 'both') useReactAppStore.getState().setAvailableChannelsView(mode)
    }

    let requestId = 0
    let controller: AbortController | undefined
    let detailController: AbortController | undefined
    const allModels = computed(() => catalogModels(catalog.value.groups)
      .sort((a, b) => a.name.localeCompare(b.name) || a.platform.localeCompare(b.platform) || a.key.localeCompare(b.key)))
    const searchMatches = computed(() => {
      const query = search.value.trim().toLowerCase()
      return allModels.value.filter(model => model.name.toLowerCase().includes(query))
    })
    const categoryModels = computed(() => searchMatches.value.filter(model => model.category === category.value))
    const models = computed(() => categoryModels.value.filter(model => !platform.value || model.platform === platform.value))
    const categoryOptions = computed(() => {
      const categories = new Set(searchMatches.value
        .filter(model => !platform.value || model.platform === platform.value)
        .map(model => model.category))
      return (['group', 'composite'] as const)
        .filter(item => categories.has(item) || item === category.value)
    })
    const platformOptions = computed(() => {
      const counts = new Map<string, number>()
      for (const model of categoryModels.value) {
        counts.set(model.platform, (counts.get(model.platform) ?? 0) + 1)
      }
      return [...counts].map(([platform, count]) => ({ platform, count }))
        .sort((a, b) => a.platform.localeCompare(b.platform))
    })
    const platformTotal = computed(() => categoryModels.value.length)

    async function loadCatalog(force = false) {
      controller?.abort()
      const id = ++requestId
      const key = catalogKey.value
      if (key === null) return
      error.value = ''
      if (force) invalidateAvailableChannelCatalog(key)
      const cached = force ? undefined : readAvailableChannelCatalog(key)
      const currentController = new AbortController()
      controller = currentController
      loading.value = !cached
      try {
        const result = cached ?? await userChannelsAPI.getCatalog({ signal: currentController.signal })
        if (id !== requestId || catalogKey.value !== key || currentController.signal.aborted) return
        catalog.value = result
        if (!cached) cacheAvailableChannelCatalog(key, result)
        const firstCategory = allModels.value[0]?.category
        if (firstCategory && !allModels.value.some(model => model.category === category.value)) {
          selectCategory(firstCategory)
        }
        if (platform.value && !allModels.value.some(model => model.category === category.value && model.platform === platform.value)) {
          platform.value = ''
        }
      } catch (err) {
        if (id !== requestId || currentController.signal.aborted) return
        invalidateAvailableChannelCatalog(key)
        catalog.value = emptyCatalog()
        error.value = extractApiErrorMessage(err, t('availableChannels.catalog.loadFailed'))
      } finally {
        if (id === requestId) {
          loading.value = false
          // Keep an open detail dialog in step with the list it came from: re-read
          // it for the new locale/prices, or close it when the model disappeared.
          if (selectedKey.value) {
            const current = models.value.find(model => model.key === selectedKey.value)
            if (current) void loadDetail(current)
            else closeDetails()
          }
        }
      }
    }

    function selectCategory(value: 'group' | 'composite') {
      if (category.value === value) return
      category.value = value
      platform.value = ''
    }

    function reset() {
      platform.value = ''
      search.value = ''
    }

    function closeDetails() {
      detailController?.abort()
      detailLoading.value = false
      selectedKey.value = null
      selectedModel.value = null
    }

    watch(models, (visible: CatalogModel[]) => {
      if (selectedKey.value && !visible.some(model => model.key === selectedKey.value)) closeDetails()
    })

    function openDetails(model: CatalogModel) {
      selectedKey.value = model.key
      selectedModel.value = null
      void loadDetail(model)
    }

    // Details are a separate query for this one card: the list never carries the
    // per-group quote tables.
    async function loadDetail(model: CatalogModel) {
      detailController?.abort()
      const currentController = new AbortController()
      detailController = currentController
      detailLoading.value = true
      try {
        const result = await userChannelsAPI.getCatalogDetail(
          { category: model.category ?? 'group', platform: model.platform, name: model.name },
          { signal: currentController.signal },
        )
        if (currentController.signal.aborted || selectedKey.value !== model.key) return
        selectedModel.value = catalogModels(result.groups).find(item => item.key === model.key) ?? null
        if (!selectedModel.value) app.showError(t('availableChannels.catalog.loadFailed'))
      } catch (err) {
        if (currentController.signal.aborted) return
        app.showError(extractApiErrorMessage(err, t('availableChannels.catalog.loadFailed')))
      } finally {
        if (!currentController.signal.aborted) detailLoading.value = false
      }
    }

    let previousIdentity: string | null | undefined
    watch(catalogKey, () => {
      ++requestId
      controller?.abort()
      if (catalogIdentity.value !== previousIdentity) {
        catalog.value = emptyCatalog()
        closeDetails()
        category.value = 'group'
        platform.value = ''
        search.value = ''
      }
      previousIdentity = catalogIdentity.value
      loading.value = false
      error.value = ''
      void loadCatalog()
    }, { immediate: true })

    onUnmounted(() => {
      stopSupport()
      stopCache()
      ++requestId
      controller?.abort()
      detailController?.abort()
    })

    return { t, selectCategory, reset, setLayout, loadCatalog, SKELETON_COUNT, openDetails, closeDetails, categoryOptions, category, search, hasActiveFilters, detailLoading, models, loading, error, catalog, activeLayout, canSwitchLayout, platform, platformTotal, platformOptions, allModels, selectedModel }
  })
  const { t, selectCategory, reset, setLayout, loadCatalog, SKELETON_COUNT, openDetails, closeDetails, categoryOptions, category, search, hasActiveFilters, detailLoading, models, loading, error, catalog, activeLayout, canSwitchLayout, platform, platformTotal, platformOptions, allModels, selectedModel } = $s
  return (
    <>
      <div className={cls("catalog-page workspace-page min-w-0", className)}>
              <h1 className="sr-only">{t('availableChannels.title')}</h1>
              <div className="catalog-toolbar-card workspace-fixed" data-testid="catalog-filters">
                {categoryOptions.value.length > 1 ? <div className="segmented-control self-start" role="tablist" aria-label={t('availableChannels.catalog.category')}>
                    {vFor(categoryOptions.value, (item) => (<button className="segmented-option"
                        type="button"
                        role="tab"
                        aria-selected={category.value === item}
                        onClick={() => selectCategory(item)}
                        key={item}>{t(`availableChannels.catalog.${item}Platforms`)}</button>))}
                  </div> : null}
                <div className="catalog-toolbar-row">
                  <label className="catalog-search-field">
                    <span className="sr-only">{t('availableChannels.catalog.searchPlaceholder')}</span>
                    <Icon className="catalog-search-icon" name="search" size="sm" aria-hidden="true" />
                    <input className="input catalog-search-input w-full"
                      type="search"
                      placeholder={t('availableChannels.catalog.searchPlaceholder')}
                      value={search.value ?? ''}
                      onChange={($event: any) => { search.value = $event.target.value }} />
                  </label>
                  <button className={cls("btn btn-secondary catalog-reset-btn", { 'is-idle': !hasActiveFilters.value })}
                    type="button"
                    onClick={reset}>{t('availableChannels.catalog.reset')}</button>
                  <div className="catalog-toolbar-right">
                    <div className="catalog-meta-pill" aria-live="polite" aria-busy={detailLoading.value}>
                      {!loading.value && !error.value ? <Fragment><strong className="catalog-meta-count">{t('availableChannels.catalog.modelCount', { count: models.value.length })}</strong><span className="catalog-meta-dot" aria-hidden="true"></span></Fragment> : null}
                      <span>
                        {t(catalog.value.user_rate_status === 'unavailable' ? 'availableChannels.catalog.referenceRange' : 'availableChannels.catalog.effectiveRange')}
                      </span>
                      {detailLoading.value ? <Fragment><span className="catalog-meta-dot" aria-hidden="true"></span><span>{t('availableChannels.catalog.detailsLoading')}</span></Fragment> : null}
                    </div>
                    {canSwitchLayout.value ? <div className="segmented-control" aria-label={t('availableChannels.catalog.viewSwitchLabel')}>
                        <button className="segmented-option"
                          type="button"
                          aria-pressed={activeLayout.value === 'list'}
                          onClick={() => setLayout('list')}>
                          <svg className="h-3.5 w-3.5 shrink-0"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11"></path></svg>
                          <span>{t('availableChannels.catalog.viewList')}</span>
                        </button>
                        <button className="segmented-option"
                          type="button"
                          aria-pressed={activeLayout.value === 'card'}
                          onClick={() => setLayout('card')}>
                          <svg className="h-3.5 w-3.5 shrink-0"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                            aria-hidden="true">
                            <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1"></rect>
                            <rect x="9" y="2.25" width="4.75" height="4.75" rx="1"></rect>
                            <rect x="2.25" y="9" width="4.75" height="4.75" rx="1"></rect>
                            <rect x="9" y="9" width="4.75" height="4.75" rx="1"></rect>
                          </svg>
                          <span>{t('availableChannels.catalog.viewCard')}</span>
                        </button>
                      </div> : null}
                    <button className="catalog-refresh-btn"
                      type="button"
                      disabled={loading.value}
                      aria-label={t('common.refresh')}
                      title={t('common.refresh')}
                      onClick={() => loadCatalog(true)}><Icon className={cls({ 'animate-spin': loading.value })} name="refresh" size="sm" /></button>
                  </div>
                </div>
                <div className="catalog-platforms">
                  <span className="catalog-platforms-label">{t('modelPlaza.filters.platformLabel')}</span>
                  <div className="catalog-platform-chips" role="group" aria-label={t('modelPlaza.filters.platformLabel')}>
                    <button className="catalog-platform-chip"
                      type="button"
                      aria-pressed={!platform.value}
                      onClick={() => platform.value = ''}>
                      <span>{t('modelPlaza.filters.all')}</span>
                      <span className="catalog-chip-count">{platformTotal.value}</span>
                    </button>
                    {vFor(platformOptions.value, (item) => (<button className="catalog-platform-chip"
                        type="button"
                        aria-pressed={platform.value === item.platform}
                        onClick={() => platform.value = item.platform}
                        key={item.platform}>
                        <PlatformIcon platform={item.platform} size="sm" />
                        <span>{item.platform}</span>
                        <span className="catalog-chip-count">{item.count}</span>
                      </button>))}
                  </div>
                </div>
              </div>
              {catalog.value.user_rate_status === 'unavailable' ? <div className="workspace-fixed flex flex-wrap items-center gap-3 rounded-lg bg-amber-50/[0.15] p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300"
                  role="status">
                  {t('availableChannels.catalog.ratesUnavailable')}
                  {" "}
                  <button className="btn btn-ghost btn-xs underline" type="button" onClick={() => loadCatalog(true)}>{t('availableChannels.catalog.retry')}</button>
                </div> : null}
              <section className="workspace-shell workspace-scroll" aria-label={t('availableChannels.title')} data-testid="catalog-results">
                {loading.value ? <div className={cls(activeLayout.value === 'list' ? 'catalog-skeleton-list' : 'catalog-grid')}
                    aria-busy="true"
                    aria-label={t('common.loading')}>
                    {vFor(SKELETON_COUNT, (i) => (<div className={cls("animate-pulse", activeLayout.value === 'list' ? 'catalog-skeleton-row' : 'catalog-skeleton-card')}
                        key={String(i)}></div>))}
                  </div> : error.value ? <div className="card py-12 text-center" role="alert">
                    <p className="text-red-600 dark:text-red-400">{error.value}</p>
                    <button className="btn btn-secondary mt-4" type="button" onClick={() => loadCatalog(true)}>{t('availableChannels.catalog.retry')}</button>
                  </div> : !models.value.length ? <div className="card py-12 text-center surface-muted">
                    <p>
                      {allModels.value.length ? t('availableChannels.catalog.noMatches') : t('availableChannels.noModels')}
                    </p>
                    {hasActiveFilters.value ? <button className="btn btn-secondary mt-4" type="button" onClick={reset}>{t('availableChannels.catalog.reset')}</button> : null}
                  </div> : activeLayout.value === 'list' ? <CatalogModelList models={models.value} rateUnavailable={catalog.value.user_rate_status === 'unavailable'} onDetails={openDetails} /> : <div className="catalog-grid">
                    {vFor(models.value, (model) => (<CatalogModelCard model={model} rateUnavailable={catalog.value.user_rate_status === 'unavailable'} onDetails={openDetails} key={model.key} />))}
                  </div>}
              </section>
              <CatalogPriceDetails model={selectedModel.value} rateUnavailable={catalog.value.user_rate_status === 'unavailable'} onClose={closeDetails} />
            </div>
    </>
  )
}
