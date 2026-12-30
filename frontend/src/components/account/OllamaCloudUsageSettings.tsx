/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage, extractI18nErrorMessage } from '@/utils/apiError'
import type { Account, OllamaCloudUsageState, OllamaCloudUsageWindow } from '@/types'
import { Icon } from '@/components/common/Icon'
import { Toggle } from '@/components/common/Toggle'
import { ConfirmDialog } from '@/components/common/overlay'

interface Props { account: Account
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OllamaCloudUsageSettings(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [state, setState] = useState<OllamaCloudUsageState | null>(props.account.ollama_cloud_usage ?? null)
  const [session, setSession] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const snapshot = state?.snapshot
  const statusLabel = (() => {
    if (!snapshot) return t('admin.accounts.ollamaCloud.notRefreshed')
    if (snapshot.status === 'unauthorized') return t('admin.accounts.ollamaCloud.unauthorized')
    if (snapshot.status === 'failed') return t('admin.accounts.ollamaCloud.failed')
    return t('admin.accounts.ollamaCloud.ok')
  })()
  const modelSummary = snapshot?.data?.models?.map(model => {
    const window = model.window === 'five_hour'
      ? t('admin.accounts.ollamaCloud.fiveHourShort')
      : t('admin.accounts.ollamaCloud.sevenDayShort')
    return `${window} ${model.model}: ${model.requests}`
  }).join(', ') || '-'

  const formatPercent = (value?: number) => typeof value === 'number' && Number.isFinite(value)
    ? `${value.toFixed(value % 1 ? 1 : 0)}%`
    : '-'
  const formatDate = (value?: string) => {
    if (!value) return '-'
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
  }
  const windowSummary = (window?: OllamaCloudUsageWindow) => {
    if (!window) return '-'
    const reset = window.reset_at ? formatDate(window.reset_at) : window.reset_text
    return reset
      ? t('admin.accounts.ollamaCloud.windowWithReset', { percent: formatPercent(window.used_percent), reset })
      : formatPercent(window.used_percent)
  }

  const applyState = (next: OllamaCloudUsageState) => {
    setState(next)
    emit('updated', next)
  }

  const load = async () => {
    setLoading(true)
    try {
      applyState(await adminAPI.accounts.getOllamaCloudUsage(propsRef.current.account.id))
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, tRef.current('admin.accounts.ollamaCloud.loadFailed')))
    } finally {
      setLoading(false)
    }
  }

  const saveSession = async () => {
    if (!session.trim()) return
    setSaving(true)
    try {
      applyState(await adminAPI.accounts.saveOllamaCloudUsageSession(props.account.id, session))
      setSession('')
      useAppStore.getState().showSuccess(t('admin.accounts.ollamaCloud.sessionSaved'))
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.sessionSaveFailed')))
    } finally {
      setSaving(false)
    }
  }

  const deleteSession = async () => {
    setSaving(true)
    setShowDeleteConfirm(false)
    try {
      applyState(await adminAPI.accounts.deleteOllamaCloudUsageSession(props.account.id))
      setSession('')
      useAppStore.getState().showSuccess(t('admin.accounts.ollamaCloud.sessionDeleted'))
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.sessionDeleteFailed')))
    } finally {
      setSaving(false)
    }
  }

  const setAutoRefresh = async (enabled: boolean) => {
    setSaving(true)
    try {
      applyState(await adminAPI.accounts.setOllamaCloudUsageAutoRefresh(props.account.id, enabled))
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.autoRefreshFailed')))
    } finally {
      setSaving(false)
    }
  }

  const refreshUsage = async () => {
    setRefreshing(true)
    try {
      applyState(await adminAPI.accounts.refreshOllamaCloudUsage(props.account.id))
      useAppStore.getState().showSuccess(t('admin.accounts.ollamaCloud.refreshSuccess'))
    } catch (error) {
      useAppStore.getState().showError(extractI18nErrorMessage(
        error,
        t,
        'admin.accounts.ollamaCloud.errors',
        t('admin.accounts.ollamaCloud.refreshFailed')
      ))
    } finally {
      setRefreshing(false)
    }
  }

  const previousAccountId = useRef(props.account.id)
  useEffect(() => {
    if (props.account.id === previousAccountId.current) return
    previousAccountId.current = props.account.id
    const next = propsRef.current.account.ollama_cloud_usage ?? null
    setState(next)
    setSession('')
    if (!next) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.account.id])

  useEffect(() => {
    if (!state) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      {state?.eligible ? <section className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="ollama-cloud-usage-settings">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.title')}</h3>
            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.ollamaCloud.sessionSecurityHint')}</p>
          </div>
          <span className={cls("whitespace-nowrap rounded px-2 py-1 text-xs font-medium", state.configured
            ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
            : 'surface-inset text-gray-600 dark:text-gray-300')}>
            {state.configured ? t('admin.accounts.ollamaCloud.configured') : t('admin.accounts.ollamaCloud.notConfigured')}
          </span>
        </div>
        {loading ? <div className="flex h-20 items-center justify-center surface-muted"><Icon className="animate-spin" name="refresh" size="sm" /></div> : <Fragment>{!state.encryption_key_configured ? <div className="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-900/20 dark:text-amber-200">{t('admin.accounts.ollamaCloud.encryptionKeyRequired')}</div> : null}{snapshot ? <div className="border-y border-[var(--surface-edge)] py-3" data-testid="ollama-cloud-usage-details">
          <div className="grid grid-cols-[minmax(4rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
            <span className="surface-muted">{t('admin.accounts.ollamaCloud.plan')}</span>
            <span className="break-words text-gray-900 dark:text-white">{snapshot.data?.plan || '-'}</span>
            {state.mode !== 'ollama_credits' ? <Fragment><span className="text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.fiveHour')}</span><span className="break-words text-gray-900 dark:text-white">{windowSummary(snapshot.data?.five_hour)}</span><span className="text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.sevenDay')}</span><span className="break-words text-gray-900 dark:text-white">{windowSummary(snapshot.data?.seven_day)}</span></Fragment> : null}
            <span className="text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.balance')}</span>
            <span className="break-words text-gray-900 dark:text-white">{snapshot.data?.balance || '-'}</span>
            <span className="surface-muted">{t('admin.accounts.ollamaCloud.models')}</span>
            <span className="break-words text-gray-900 dark:text-white">{modelSummary}</span>
            <span className="surface-muted">{t('admin.accounts.ollamaCloud.status')}</span>
            <span className="break-words font-medium text-gray-900 dark:text-white">{statusLabel}</span>
            <span className="surface-muted">{t('admin.accounts.ollamaCloud.updatedAt')}</span>
            <span className="break-words text-gray-900 dark:text-white">{formatDate(snapshot.fetched_at || snapshot.last_attempt_at)}</span>
          </div>
          {snapshot.last_error ? <p className="mt-2 break-words border-t border-[var(--surface-edge)] pt-2 text-xs text-amber-700 dark:text-amber-300">
            {t(`admin.accounts.ollamaCloud.errors.${snapshot.last_error}`, snapshot.last_error)}
          </p> : null}
        </div> : null}<div>
          <label className="input-label" htmlFor="ollama-cloud-session">{t('admin.accounts.ollamaCloud.sessionLabel')}</label>
          <textarea className="input font-mono text-xs"
            id="ollama-cloud-session"
            rows={3}
            autoComplete="new-password"
            data-1p-ignore
            data-lpignore="true"
            data-bwignore="true"
            placeholder={t('admin.accounts.ollamaCloud.sessionPlaceholder')}
            value={session ?? ''}
            onChange={($event: any) => setSession($event.target.value)}></textarea>
          <p className="input-hint">{t('admin.accounts.ollamaCloud.writeOnlyHint')}</p>
        </div><div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary btn-sm"
            type="button"
            disabled={saving || !session.trim() || !state.encryption_key_configured}
            data-testid="ollama-cloud-session-save"
            onClick={saveSession}><Icon className="mr-1.5" name="check" size="xs" />{" "}{t('common.save')}</button>
          {state.configured ? <button className="btn btn-secondary btn-sm text-red-600 dark:text-red-400"
            type="button"
            disabled={saving}
            data-testid="ollama-cloud-session-delete"
            onClick={() => setShowDeleteConfirm(true)}>
            <Icon className="mr-1.5" name="trash" size="xs" />
            {" "}
            {t('admin.accounts.ollamaCloud.deleteSession')}
          </button> : null}
          {state.configured ? <button className="btn btn-secondary btn-sm"
            type="button"
            disabled={refreshing}
            data-testid="ollama-cloud-refresh"
            onClick={refreshUsage}>
            <Icon className={cls("mr-1.5", { 'animate-spin': refreshing })} name="refresh" size="xs" />
            {" "}
            {t('admin.accounts.ollamaCloud.refreshNow')}
          </button> : null}
        </div>{state.configured ? <div className="flex items-center justify-between gap-4 border-t border-[var(--surface-edge)] pt-4">
          <div>
            <label className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.autoRefresh')}</label>
            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.ollamaCloud.autoRefreshHint')}</p>
          </div>
          <Toggle modelValue={state.auto_refresh_enabled}
            disabled={saving}
            data-testid="ollama-cloud-auto-refresh"
            onChange={setAutoRefresh} />
        </div> : null}</Fragment>}
        <ConfirmDialog open={showDeleteConfirm}
          title={t('admin.accounts.ollamaCloud.deleteSession')}
          message={t('admin.accounts.ollamaCloud.deleteConfirm')}
          confirmText={t('common.delete')}
          cancelText={t('common.cancel')}
          danger={true}
          onConfirm={deleteSession}
          onClose={() => setShowDeleteConfirm(false)} />
      </section> : null}
    </>
  )
}
