/* eslint-disable @typescript-eslint/no-explicit-any */
import './catalogPage.css'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { catalogModels, type CatalogModel } from '@/components/channels/catalog'
import userChannelsAPI, { type ChannelCatalog } from '@/api/channels'
import type { CatalogLayout, CatalogView } from '@/types'
import { useAppStore as useReactAppStore, availableChannelsLayout } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useUserView } from '@/hooks/useUserView'
import { getLocale } from '@/i18n'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { availableChannelCatalogGeneration, cacheAvailableChannelCatalog, invalidateAvailableChannelCatalog, readAvailableChannelCatalog, sessionGeneration } from '@/utils/availableChannelCatalogCache'
import { extractApiErrorMessage } from '@/utils/apiError'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { PageHead } from '@/components/layout/PageHead'
import CatalogModelList from '@/components/channels/CatalogModelList'
import CatalogModelCard from '@/components/channels/CatalogModelCard'
import CatalogPriceDetails from '@/components/channels/CatalogPriceDetails'

const liveLayout: { policy: CatalogLayout; view: CatalogView } = { policy: 'list', view: 'card' }

export default function AvailableChannelsPage({ className }: { className?: string } = {}) {
  const { t } = useTranslation()
  liveLayout.policy = useReactAppStore(availableChannelsLayout)
  liveLayout.view = useReactAppStore(state => state.availableChannelsView)
  const actor = useAuthStore(state => state.user)
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const { user: viewedUser } = useUserView()
  const SKELETON_COUNT = 9

  const [supportVersion, setSupportVersion] = useState(0)
  const [cacheVersion, setCacheVersion] = useState(0)
  useEffect(() => adminSupportContext.subscribe(() => setSupportVersion(v => v + 1)), [])
  useEffect(() => sessionGeneration.subscribe(() => setCacheVersion(v => v + 1)), [])

  const catalogIdentity = (() => {
    void supportVersion
    void cacheVersion
    const actorId = actor?.id
    const userId = viewedUser?.id
    const support = adminSupportContext.value
    if (!isAuthenticated || actorId == null || userId == null || (support && support.actorId !== actorId)) return null
    return JSON.stringify([availableChannelCatalogGeneration(), actorId, support ? userId : null])
  })()

  // Re-reads follow the actor/support identity and the API locale, so a locale
  // switch re-queries instead of showing the previous language's group names.
  const catalogKey = catalogIdentity === null ? null : JSON.stringify([catalogIdentity, getLocale()])
  const catalogIdentityRef = useRef(catalogIdentity)
  catalogIdentityRef.current = catalogIdentity
  const catalogKeyRef = useRef(catalogKey)
  catalogKeyRef.current = catalogKey

  const emptyCatalog = (): ChannelCatalog => ({ groups: [], user_rate_status: 'not_requested' })
  const [catalog, setCatalog] = useState<ChannelCatalog>(emptyCatalog)
  const catalogRef = useRef(catalog)
  catalogRef.current = catalog
  const [category, setCategory] = useState<'group' | 'composite'>('group')
  const categoryRef = useRef(category)
  categoryRef.current = category
  const [platform, setPlatform] = useState('')
  const platformRef = useRef(platform)
  platformRef.current = platform
  const [search, setSearch] = useState('')
  const searchRef = useRef(search)
  searchRef.current = search
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const selectedKeyRef = useRef(selectedKey)
  selectedKeyRef.current = selectedKey
  const [selectedModel, setSelectedModel] = useState<CatalogModel | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const canSwitchLayout = liveLayout.policy === 'both'
  const activeLayout: CatalogView = liveLayout.policy === 'both' ? liveLayout.view : liveLayout.policy
  const hasActiveFilters = Boolean(search.trim() || platform)

  function setLayout(mode: CatalogView) {
    if (liveLayout.policy === 'both') useReactAppStore.getState().setAvailableChannelsView(mode)
  }

  const requestId = useRef(0)
  const controller = useRef<AbortController | undefined>(undefined)
  const detailController = useRef<AbortController | undefined>(undefined)
  const allModels = catalogModels(catalog.groups)
    .sort((a, b) => a.name.localeCompare(b.name) || a.platform.localeCompare(b.platform) || a.key.localeCompare(b.key))
  const searchMatches = allModels.filter(model => model.name.toLowerCase().includes(search.trim().toLowerCase()))
  const categoryModels = searchMatches.filter(model => model.category === category)
  const models = categoryModels.filter(model => !platform || model.platform === platform)
  const categoryOptions = (() => {
    const categories = new Set(searchMatches
      .filter(model => !platform || model.platform === platform)
      .map(model => model.category))
    return (['group', 'composite'] as const)
      .filter(item => categories.has(item) || item === category)
  })()
  const platformOptions = (() => {
    const counts = new Map<string, number>()
    for (const model of categoryModels) {
      counts.set(model.platform, (counts.get(model.platform) ?? 0) + 1)
    }
    return [...counts].map(([platform, count]) => ({ platform, count }))
      .sort((a, b) => a.platform.localeCompare(b.platform))
  })()
  const platformTotal = categoryModels.length

  async function loadCatalog(force = false) {
    controller.current?.abort()
    const id = ++requestId.current
    const key = catalogKeyRef.current
    if (key === null) return
    setError('')
    if (force) invalidateAvailableChannelCatalog(key)
    const cached = force ? undefined : readAvailableChannelCatalog(key)
    const currentController = new AbortController()
    controller.current = currentController
    setLoading(!cached)
    try {
      const result = cached ?? await userChannelsAPI.getCatalog({ signal: currentController.signal })
      if (id !== requestId.current || catalogKeyRef.current !== key || currentController.signal.aborted) return
      setCatalog(result)
      catalogRef.current = result
      if (!cached) cacheAvailableChannelCatalog(key, result)
      const nextAllModels = catalogModels(result.groups)
        .sort((a, b) => a.name.localeCompare(b.name) || a.platform.localeCompare(b.platform) || a.key.localeCompare(b.key))
      const firstCategory = nextAllModels[0]?.category
      if (firstCategory && !nextAllModels.some(model => model.category === categoryRef.current)) {
        if (categoryRef.current !== firstCategory) {
          categoryRef.current = firstCategory
          setCategory(firstCategory)
          platformRef.current = ''
          setPlatform('')
        }
      }
      if (platformRef.current && !nextAllModels.some(model => model.category === categoryRef.current && model.platform === platformRef.current)) {
        platformRef.current = ''
        setPlatform('')
      }
    } catch (err) {
      if (id !== requestId.current || currentController.signal.aborted) return
      invalidateAvailableChannelCatalog(key)
      setCatalog(emptyCatalog())
      catalogRef.current = emptyCatalog()
      setError(extractApiErrorMessage(err, t('availableChannels.catalog.loadFailed')))
    } finally {
      if (id === requestId.current) {
        setLoading(false)
        // Keep an open detail dialog in step with the list it came from: re-read
        // it for the new locale/prices, or close it when the model disappeared.
        if (selectedKeyRef.current) {
          const currentModels = catalogModels(catalogRef.current.groups)
            .filter(model => model.category === categoryRef.current && (!platformRef.current || model.platform === platformRef.current))
          const current = currentModels.find(model => model.key === selectedKeyRef.current)
          if (current) void loadDetail(current)
          else closeDetails()
        }
      }
    }
  }

  function selectCategory(value: 'group' | 'composite') {
    if (categoryRef.current === value) return
    categoryRef.current = value
    setCategory(value)
    platformRef.current = ''
    setPlatform('')
  }

  function reset() {
    platformRef.current = ''
    setPlatform('')
    searchRef.current = ''
    setSearch('')
  }

  function closeDetails() {
    detailController.current?.abort()
    setDetailLoading(false)
    selectedKeyRef.current = null
    setSelectedKey(null)
    setSelectedModel(null)
  }

  function openDetails(model: CatalogModel) {
    selectedKeyRef.current = model.key
    setSelectedKey(model.key)
    setSelectedModel(null)
    void loadDetail(model)
  }

  // Details are a separate query for this one card: the list never carries the
  // per-group quote tables.
  async function loadDetail(model: CatalogModel) {
    detailController.current?.abort()
    const currentController = new AbortController()
    detailController.current = currentController
    setDetailLoading(true)
    try {
      const result = await userChannelsAPI.getCatalogDetail(
        { category: model.category ?? 'group', platform: model.platform, name: model.name },
        { signal: currentController.signal },
      )
      if (currentController.signal.aborted || selectedKeyRef.current !== model.key) return
      const found = catalogModels(result.groups).find(item => item.key === model.key) ?? null
      setSelectedModel(found)
      if (!found) useReactAppStore.getState().showError(t('availableChannels.catalog.loadFailed'))
    } catch (err) {
      if (currentController.signal.aborted) return
      useReactAppStore.getState().showError(extractApiErrorMessage(err, t('availableChannels.catalog.loadFailed')))
    } finally {
      if (!currentController.signal.aborted) setDetailLoading(false)
    }
  }

  const previousIdentity = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    ++requestId.current
    controller.current?.abort()
    if (catalogIdentityRef.current !== previousIdentity.current) {
      setCatalog(emptyCatalog())
      catalogRef.current = emptyCatalog()
      closeDetails()
      categoryRef.current = 'group'
      setCategory('group')
      platformRef.current = ''
      setPlatform('')
      searchRef.current = ''
      setSearch('')
    }
    previousIdentity.current = catalogIdentityRef.current
    setLoading(false)
    setError('')
    void loadCatalog()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogKey])

  useEffect(() => {
    if (selectedKeyRef.current && !models.some(model => model.key === selectedKeyRef.current)) closeDetails()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models])

  useEffect(() => () => {
    ++requestId.current
    controller.current?.abort()
    detailController.current?.abort()
  }, [])

  return (
    <>
      <div className={cls("catalog-page workspace-page min-w-0", className)}>
        <PageHead title={t('availableChannels.title')} description={t('availableChannels.description')} />
        <div className="catalog-toolbar-card workspace-fixed" data-testid="catalog-filters">
          {categoryOptions.length > 1 ? <div className="segmented-control self-start" role="tablist" aria-label={t('availableChannels.catalog.category')}>
            {categoryOptions.map((item) => (<button className="segmented-option"
              type="button"
              role="tab"
              aria-selected={category === item}
              onClick={() => selectCategory(item)}
              key={item}>{t(`availableChannels.catalog.${item}Platforms`)}</button>))}
          </div> : null}
          <div className="catalog-toolbar-row">
            <div className="catalog-search-field">
              <span className="input-label">{t('common.search')}</span>
              <div className="relative">
                <Icon className="catalog-search-icon" name="search" size="sm" aria-hidden="true" />
                <input className="input catalog-search-input w-full"
                  type="search"
                  placeholder={t('availableChannels.catalog.searchPlaceholder')}
                  value={search ?? ''}
                  onChange={($event: any) => { const value = $event.target.value; searchRef.current = value; setSearch(value) }} />
              </div>
            </div>
            <button className={cls("btn btn-secondary catalog-reset-btn", { 'is-idle': !hasActiveFilters })}
              type="button"
              onClick={reset}>{t('availableChannels.catalog.reset')}</button>
            <div className="catalog-toolbar-right">
              <div className="catalog-meta-pill" aria-live="polite" aria-busy={detailLoading}>
                {!loading && !error ? <Fragment><strong className="catalog-meta-count">{t('availableChannels.catalog.modelCount', { count: models.length })}</strong><span className="catalog-meta-dot" aria-hidden="true"></span></Fragment> : null}
                <span>
                  {t(catalog.user_rate_status === 'unavailable' ? 'availableChannels.catalog.referenceRange' : 'availableChannels.catalog.effectiveRange')}
                </span>
                {detailLoading ? <Fragment><span className="catalog-meta-dot" aria-hidden="true"></span><span>{t('availableChannels.catalog.detailsLoading')}</span></Fragment> : null}
              </div>
              {canSwitchLayout ? <div className="segmented-control" aria-label={t('availableChannels.catalog.viewSwitchLabel')}>
                <button className="segmented-option"
                  type="button"
                  aria-pressed={activeLayout === 'list'}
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
                  aria-pressed={activeLayout === 'card'}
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
                disabled={loading}
                aria-label={t('common.refresh')}
                title={t('common.refresh')}
                onClick={() => loadCatalog(true)}><Icon className={cls({ 'animate-spin': loading })} name="refresh" size="sm" /></button>
            </div>
          </div>
          <div className="catalog-platforms">
            <span className="catalog-platforms-label">{t('modelPlaza.filters.platformLabel')}</span>
            <div className="catalog-platform-chips" role="group" aria-label={t('modelPlaza.filters.platformLabel')}>
              <button className="catalog-platform-chip"
                type="button"
                aria-pressed={!platform}
                onClick={() => { platformRef.current = ''; setPlatform('') }}>
                <span>{t('modelPlaza.filters.all')}</span>
                <span className="catalog-chip-count">{platformTotal}</span>
              </button>
              {platformOptions.map((item) => (<button className="catalog-platform-chip"
                type="button"
                aria-pressed={platform === item.platform}
                onClick={() => { platformRef.current = item.platform; setPlatform(item.platform) }}
                key={item.platform}>
                <PlatformIcon platform={item.platform} size="sm" />
                <span>{item.platform}</span>
                <span className="catalog-chip-count">{item.count}</span>
              </button>))}
            </div>
          </div>
        </div>
        {catalog.user_rate_status === 'unavailable' ? <div className="workspace-fixed flex flex-wrap items-center gap-3 rounded-lg bg-amber-50/[0.15] p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300"
          role="status">
          {t('availableChannels.catalog.ratesUnavailable')}
          {" "}
          <button className="btn btn-ghost btn-xs underline" type="button" onClick={() => loadCatalog(true)}>{t('availableChannels.catalog.retry')}</button>
        </div> : null}
        <section className="workspace-shell workspace-scroll" aria-label={t('availableChannels.title')} data-testid="catalog-results">
          {loading ? <div className={cls(activeLayout === 'list' ? 'catalog-skeleton-list' : 'catalog-grid')}
            aria-busy="true"
            aria-label={t('common.loading')}>
            {Array.from({ length: SKELETON_COUNT }, (_, i) => (<div className={cls("animate-pulse", activeLayout === 'list' ? 'catalog-skeleton-row' : 'catalog-skeleton-card')}
              key={String(i + 1)}></div>))}
          </div> : error ? <div className="card state-card" role="alert">
            <p className="text-red-600 dark:text-red-400">{error}</p>
            <button className="btn btn-secondary" type="button" onClick={() => loadCatalog(true)}>{t('availableChannels.catalog.retry')}</button>
          </div> : !models.length ? <div className="card state-card surface-muted">
            <p>
              {allModels.length ? t('availableChannels.catalog.noMatches') : t('availableChannels.noModels')}
            </p>
            {hasActiveFilters ? <button className="btn btn-secondary" type="button" onClick={reset}>{t('availableChannels.catalog.reset')}</button> : null}
          </div> : activeLayout === 'list' ? <CatalogModelList models={models} rateUnavailable={catalog.user_rate_status === 'unavailable'} onDetails={openDetails} /> : <div className="catalog-grid">
            {models.map((model) => (<CatalogModelCard model={model} rateUnavailable={catalog.user_rate_status === 'unavailable'} onDetails={openDetails} key={model.key} />))}
          </div>}
        </section>
        <CatalogPriceDetails model={selectedModel} rateUnavailable={catalog.user_rate_status === 'unavailable'} onClose={closeDetails} />
      </div>
    </>
  )
}
