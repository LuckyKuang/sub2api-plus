import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '@/components/common/Icon'
import { PageHead } from '@/components/layout/PageHead'
import { getImageTaskModes, type ImageTaskModes } from '@/api/imageTasks'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext } from '@/utils/adminSupportContext'
import AsyncImageView from './AsyncImageView'
import BatchImageGuideView from './BatchImageGuideView'
import './imageTasks/modes.css'

type Mode = 'ordinary' | 'batch'

export default function ImageTasksPage() {
  const actor = useAuthStore(state => state.user?.id)
  const supportTarget = adminSupportContext.value?.userId
  return <ImageTasksShell key={`${actor ?? 'self'}/${supportTarget ?? 'self'}`} />
}

function ImageTasksShell() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [modes, setModes] = useState<ImageTaskModes | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    getImageTaskModes()
      .then(value => { if (alive) { setModes(value); setLoading(false) } })
      .catch(() => { if (alive) { setModes(null); setLoading(false) } })
    return () => { alive = false }
  }, [])

  const requestedParam = params.get('mode')
  const requestedMode: Mode | null = requestedParam === 'batch' || requestedParam === 'ordinary' ? requestedParam : null
  const ordinaryAvailable = modes?.ordinary?.can_view === true
  const batchAvailable = modes?.batch?.can_view === true
  const anyAvailable = ordinaryAvailable || batchAvailable
  const requestedUnavailable = requestedMode !== null && modes?.[requestedMode]?.can_view === false
  const requestedReason = requestedMode ? modes?.[requestedMode]?.reason : undefined

  let mode: Mode = 'ordinary'
  if (requestedMode === 'batch' && batchAvailable) mode = 'batch'
  else if (requestedMode === 'ordinary' && ordinaryAvailable) mode = 'ordinary'
  else if (!ordinaryAvailable) mode = 'batch'

  const showSwitcher = ordinaryAvailable && batchAvailable
  const canSubmit = modes?.[mode]?.can_submit === true
  const canSubmitOrdinary = modes?.ordinary?.can_submit === true
  const canSubmitBatch = modes?.batch?.can_submit === true
  const modeCards: Array<{ key: Mode; icon: 'sparkles' | 'grid'; title: string }> = [
    { key: 'ordinary', icon: 'sparkles', title: t('imageTasks.modes.ordinary.title') },
    { key: 'batch', icon: 'grid', title: t('imageTasks.modes.batch.title') },
  ]

  function reasonLabel(reason?: string) {
    if (!reason) return t(modes ? 'imageTasks.reasons.ready' : 'imageTasks.reasons.dependency_unavailable')
    const key = 'imageTasks.reasons.' + reason
    const translated = t(key)
    return translated === key ? reason : translated
  }

  function selectMode(next: Mode) {
    if (next === mode) return
    setParams({ mode: next }, { replace: true })
  }

  // The mode header is the shared tab switch: it renders only when both modes
  // are available. With a single mode the whole row stays hidden and the query
  // card starts directly with the filters.
  const modeHeader = !loading && anyAvailable && showSwitcher ? <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2.5" data-testid="image-tasks-header">
    <div className="flex flex-wrap items-center gap-3">
      <div className="mode-switcher" data-testid="image-task-mode-switcher">
        <div className="mode-switcher-track">
          {modeCards.map(card => <button
            key={card.key}
            type="button"
            className={'mode-card' + (mode === card.key ? ' mode-card-active' : '')}
            aria-pressed={mode === card.key}
            data-testid={'image-task-mode-' + card.key}
            onClick={() => selectMode(card.key)}
          >
            <span className="mode-card-icon"><Icon name={card.icon} size="sm" /></span>
            <span className="mode-card-title">{card.title}</span>
          </button>)}
        </div>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2.5">
      <p className="text-xs surface-muted">{t('imageTasks.ownership.' + mode)}</p>
      {!canSubmit && <span role="status" className="badge badge-warning max-w-full whitespace-normal text-left" data-testid="image-tasks-readonly">
        {t('imageTasks.readOnly', { reason: reasonLabel(modes?.[mode]?.reason) })}
      </span>}
    </div>
  </div> : null

  return <div className="image-tasks-shell">
    <PageHead title={t('imageTasks.title')} description={t('imageTasks.description')} />
    {loading
      ? <p role="status" className="card state-card text-sm surface-muted" data-testid="image-tasks-loading">{t('common.loading')}</p>
      : requestedUnavailable
        ? <p role="status" className="card p-4 surface-muted" data-testid="image-tasks-requested-unavailable">
          {t('imageTasks.requestedUnavailable', { mode: t('imageTasks.modes.' + requestedMode + '.title'), reason: reasonLabel(requestedReason) })}
        </p>
        : null}
    {!loading && !anyAvailable && <div className="card workspace-shell state-card card-enter" data-testid="image-tasks-unavailable">
      <div className="mx-auto max-w-lg text-center">
        <Icon name="sparkles" size="xl" className="mx-auto mb-4 h-12 w-12 surface-muted" />
        <p className="text-lg font-medium text-gray-900 dark:text-gray-100">{t('imageTasks.unavailable.title')}</p>
        <p className="mt-2 text-sm surface-muted">{t('imageTasks.unavailable.hint')}</p>
        <ul className="mt-4 space-y-1 text-sm surface-muted">
          <li>{t('imageTasks.unavailable.ordinary', { reason: reasonLabel(modes?.ordinary?.reason) })}</li>
          <li>{t('imageTasks.unavailable.batch', { reason: reasonLabel(modes?.batch?.reason) })}</li>
        </ul>
      </div>
    </div>}
    {!loading && anyAvailable && <>
      {ordinaryAvailable && <div className="image-task-panel" data-testid="image-task-panel" data-mode="ordinary" hidden={mode !== 'ordinary'}>
        <AsyncImageView key="ordinary" embedded canSubmit={canSubmitOrdinary} embeddedHeader={mode === 'ordinary' ? modeHeader : undefined} />
      </div>}
      {batchAvailable && <div className="image-task-panel" data-testid="image-task-panel" data-mode="batch" hidden={mode !== 'batch'}>
        <BatchImageGuideView key="batch" embedded canSubmit={canSubmitBatch} embeddedHeader={mode === 'batch' ? modeHeader : undefined} />
      </div>}
    </>}
  </div>
}
