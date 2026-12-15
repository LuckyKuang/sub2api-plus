/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/OllamaCloudUsageSettings.vue
import { useSetup, ref, computed, watch, onMounted, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/lib/vueCompatServices'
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
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const appStore = useAppStore()
    const state = ref<OllamaCloudUsageState | null>(props.account.ollama_cloud_usage ?? null)
    const session = ref('')
    const loading = ref(false)
    const saving = ref(false)
    const refreshing = ref(false)
    const showDeleteConfirm = ref(false)
    const snapshot = computed(() => state.value?.snapshot)
    const statusLabel = computed(() => {
      if (!snapshot.value) return t('admin.accounts.ollamaCloud.notRefreshed')
      if (snapshot.value.status === 'unauthorized') return t('admin.accounts.ollamaCloud.unauthorized')
      if (snapshot.value.status === 'failed') return t('admin.accounts.ollamaCloud.failed')
      return t('admin.accounts.ollamaCloud.ok')
    })
    const modelSummary = computed(() => snapshot.value?.data?.models?.map(model => {
      const window = model.window === 'five_hour'
        ? t('admin.accounts.ollamaCloud.fiveHourShort')
        : t('admin.accounts.ollamaCloud.sevenDayShort')
      return `${window} ${model.model}: ${model.requests}`
    }).join(', ') || '-')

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
      state.value = next
      emit('updated', next)
    }

    const load = async () => {
      loading.value = true
      try {
        applyState(await adminAPI.accounts.getOllamaCloudUsage(props.account.id))
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.loadFailed')))
      } finally {
        loading.value = false
      }
    }

    const saveSession = async () => {
      if (!session.value.trim()) return
      saving.value = true
      try {
        applyState(await adminAPI.accounts.saveOllamaCloudUsageSession(props.account.id, session.value))
        session.value = ''
        appStore.showSuccess(t('admin.accounts.ollamaCloud.sessionSaved'))
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.sessionSaveFailed')))
      } finally {
        saving.value = false
      }
    }

    const deleteSession = async () => {
      saving.value = true
      showDeleteConfirm.value = false
      try {
        applyState(await adminAPI.accounts.deleteOllamaCloudUsageSession(props.account.id))
        session.value = ''
        appStore.showSuccess(t('admin.accounts.ollamaCloud.sessionDeleted'))
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.sessionDeleteFailed')))
      } finally {
        saving.value = false
      }
    }

    const setAutoRefresh = async (enabled: boolean) => {
      saving.value = true
      try {
        applyState(await adminAPI.accounts.setOllamaCloudUsageAutoRefresh(props.account.id, enabled))
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('admin.accounts.ollamaCloud.autoRefreshFailed')))
      } finally {
        saving.value = false
      }
    }

    const refreshUsage = async () => {
      refreshing.value = true
      try {
        applyState(await adminAPI.accounts.refreshOllamaCloudUsage(props.account.id))
        appStore.showSuccess(t('admin.accounts.ollamaCloud.refreshSuccess'))
      } catch (error) {
        appStore.showError(extractI18nErrorMessage(
          error,
          t,
          'admin.accounts.ollamaCloud.errors',
          t('admin.accounts.ollamaCloud.refreshFailed')
        ))
      } finally {
        refreshing.value = false
      }
    }

    watch(() => props.account.id, () => {
      state.value = props.account.ollama_cloud_usage ?? null
      session.value = ''
      if (!state.value) void load()
    })

    onMounted(() => {
      if (!state.value) void load()
    })

    return { t, windowSummary, formatDate, saveSession, refreshUsage, setAutoRefresh, deleteSession, state, loading, snapshot, modelSummary, statusLabel, session, saving, showDeleteConfirm, refreshing }
  }, props)
  const { t, windowSummary, formatDate, saveSession, refreshUsage, setAutoRefresh, deleteSession, state, loading, snapshot, modelSummary, statusLabel, session, saving, showDeleteConfirm, refreshing } = $s
  return (
    <>
      {state.value?.eligible ? <section className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="ollama-cloud-usage-settings">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.title')}</h3>
                    <p className="mt-1 text-xs surface-muted">{t('admin.accounts.ollamaCloud.sessionSecurityHint')}</p>
                  </div>
                  <span className={cls("whitespace-nowrap rounded px-2 py-1 text-xs font-medium", state.value.configured
                ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'surface-inset text-gray-600 dark:text-gray-300')}>
                    {state.value.configured ? t('admin.accounts.ollamaCloud.configured') : t('admin.accounts.ollamaCloud.notConfigured')}
                  </span>
                </div>
                {loading.value ? <div className="flex h-20 items-center justify-center surface-muted"><Icon className="animate-spin" name="refresh" size="sm" /></div> : <Fragment>{!state.value.encryption_key_configured ? <div className="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-900/20 dark:text-amber-200">{t('admin.accounts.ollamaCloud.encryptionKeyRequired')}</div> : null}{snapshot.value ? <div className="border-y border-[var(--surface-edge)] py-3" data-testid="ollama-cloud-usage-details">
                        <div className="grid grid-cols-[minmax(4rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
                          <span className="surface-muted">{t('admin.accounts.ollamaCloud.plan')}</span>
                          <span className="break-words text-gray-900 dark:text-white">{snapshot.value.data?.plan || '-'}</span>
                          {state.value.mode !== 'ollama_credits' ? <Fragment><span className="text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.fiveHour')}</span><span className="break-words text-gray-900 dark:text-white">{windowSummary(snapshot.value.data?.five_hour)}</span><span className="text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.sevenDay')}</span><span className="break-words text-gray-900 dark:text-white">{windowSummary(snapshot.value.data?.seven_day)}</span></Fragment> : null}
                          <span className="text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.balance')}</span>
                          <span className="break-words text-gray-900 dark:text-white">{snapshot.value.data?.balance || '-'}</span>
                          <span className="surface-muted">{t('admin.accounts.ollamaCloud.models')}</span>
                          <span className="break-words text-gray-900 dark:text-white">{modelSummary.value}</span>
                          <span className="surface-muted">{t('admin.accounts.ollamaCloud.status')}</span>
                          <span className="break-words font-medium text-gray-900 dark:text-white">{statusLabel.value}</span>
                          <span className="surface-muted">{t('admin.accounts.ollamaCloud.updatedAt')}</span>
                          <span className="break-words text-gray-900 dark:text-white">{formatDate(snapshot.value.fetched_at || snapshot.value.last_attempt_at)}</span>
                        </div>
                        {snapshot.value.last_error ? <p className="mt-2 break-words border-t border-[var(--surface-edge)] pt-2 text-xs text-amber-700 dark:text-amber-300">
                            {t(`admin.accounts.ollamaCloud.errors.${snapshot.value.last_error}`, snapshot.value.last_error)}
                          </p> : null}
                      </div> : null}<div>
                      <label className="input-label" htmlFor="ollama-cloud-session">{t('admin.accounts.ollamaCloud.sessionLabel')}</label>
                      <textarea className="input font-mono text-xs"
                        id="ollama-cloud-session"
                        rows="3"
                        autoComplete="new-password"
                        data-1p-ignore
                        data-lpignore="true"
                        data-bwignore="true"
                        placeholder={t('admin.accounts.ollamaCloud.sessionPlaceholder')}
                        value={session.value ?? ''}
                        onChange={($event: any) => { session.value = $event.target.value }}></textarea>
                      <p className="input-hint">{t('admin.accounts.ollamaCloud.writeOnlyHint')}</p>
                    </div><div className="flex flex-wrap items-center gap-2">
                      <button className="btn btn-primary btn-sm"
                        type="button"
                        disabled={saving.value || !session.value.trim() || !state.value.encryption_key_configured}
                        data-testid="ollama-cloud-session-save"
                        onClick={saveSession}><Icon className="mr-1.5" name="check" size="xs" />{" "}{t('common.save')}</button>
                      {state.value.configured ? <button className="btn btn-secondary btn-sm text-red-600 dark:text-red-400"
                          type="button"
                          disabled={saving.value}
                          data-testid="ollama-cloud-session-delete"
                          onClick={($event: any) => showDeleteConfirm.value = true}>
                          <Icon className="mr-1.5" name="trash" size="xs" />
                          {" "}
                          {t('admin.accounts.ollamaCloud.deleteSession')}
                        </button> : null}
                      {state.value.configured ? <button className="btn btn-secondary btn-sm"
                          type="button"
                          disabled={refreshing.value}
                          data-testid="ollama-cloud-refresh"
                          onClick={refreshUsage}>
                          <Icon className={cls("mr-1.5", { 'animate-spin': refreshing.value })} name="refresh" size="xs" />
                          {" "}
                          {t('admin.accounts.ollamaCloud.refreshNow')}
                        </button> : null}
                    </div>{state.value.configured ? <div className="flex items-center justify-between gap-4 border-t border-[var(--surface-edge)] pt-4">
                        <div>
                          <label className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.autoRefresh')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.ollamaCloud.autoRefreshHint')}</p>
                        </div>
                        <Toggle modelValue={state.value.auto_refresh_enabled}
                          disabled={saving.value}
                          data-testid="ollama-cloud-auto-refresh"
                          onUpdateModelValue={setAutoRefresh} />
                      </div> : null}</Fragment>}
                <ConfirmDialog open={showDeleteConfirm.value}
                  title={t('admin.accounts.ollamaCloud.deleteSession')}
                  message={t('admin.accounts.ollamaCloud.deleteConfirm')}
                  confirmText={t('common.delete')}
                  cancelText={t('common.cancel')}
                  danger={true}
                  onConfirm={deleteSession}
                  onClose={($event: any) => showDeleteConfirm.value = false} />
              </section> : null}
    </>
  )
}
