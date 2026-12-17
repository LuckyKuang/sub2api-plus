/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/ZhipuLinkPanel.vue
import { useSetup, ref, computed, watch, onMounted, useI18n, cls, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useZhipuOAuth, zhipuPlanNeedsTeamScope } from '@/lib/vue_useZhipuOAuth'
import type { ZhipuPlanKind, ZhipuProvider } from '@/api/admin/zhipu'
import { Select } from '@/components/common/Select'

interface Props { proxyId?: number 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ZhipuLinkPanel(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const {
      capabilities,
      session,
      ready,
      loading,
      polling,
      error,
      loadCapabilities,
      startLink,
      pollOnce,
      exchangeLink,
      createAccount,
      cancelLink,
      expired
    } = useZhipuOAuth()

    const provider = ref<ZhipuProvider>('bigmodel')
    const planKind = ref<ZhipuPlanKind>('individual-coding-plan')
    const teamOrganization = ref('')
    const teamProject = ref('')
    const name = ref('')
    const concurrency = ref(3)
    const priority = ref(0)
    const callback = ref('')
    const showFallback = ref(false)

    const needsTeamScope = computed(() => zhipuPlanNeedsTeamScope(planKind.value))
    const planOptions = computed(() => {
      const current = capabilities.value
      return current?.plan_kinds.map(item => {
        const disabled = !current.supported_plan_kinds.includes(item)
        return {
          value: item,
          label: t(`admin.accounts.oauth.zhipu.plans.${item}`) + (disabled ? ` (${t('admin.accounts.oauth.zhipu.unsupported')})` : ''),
          disabled
        }
      }) ?? []
    })

    onMounted(loadCapabilities)
    watch(() => props.proxyId, () => {
      cancelLink()
      callback.value = ''
      showFallback.value = false
    })

    async function start() {
      // startLink schedules the poll loop from the platform's own interval.
      await startLink(provider.value, props.proxyId)
    }

    async function pollNow() {
      await pollOnce()
    }

    async function submitCallback() {
      await exchangeLink(callback.value, props.proxyId)
    }

    function cancel() {
      cancelLink()
    }

    async function create() {
      // A team plan without its scope is rejected by the server with a specific
      // message, so the panel does not duplicate that validation.
      const ok = await createAccount({
        plan_kind: planKind.value,
        ...(needsTeamScope.value
          ? { team_organization: teamOrganization.value.trim(), team_project: teamProject.value.trim() }
          : {}),
        ...(name.value.trim() ? { name: name.value.trim() } : {}),
        concurrency: concurrency.value,
        priority: priority.value,
        ...(props.proxyId ? { proxy_id: props.proxyId } : {})
      })
      if (ok) {
        emit('created')
      }
    }

    return { t, polling, ready, capabilities, expired, session, loading, pollNow, cancel, submitCallback, start, create, error, provider, planOptions, planKind, teamOrganization, teamProject, needsTeamScope, showFallback, callback, name, concurrency, priority }
  }, props)
  const { t, polling, ready, capabilities, expired, session, loading, pollNow, cancel, submitCallback, start, create, error, provider, planOptions, planKind, teamOrganization, teamProject, needsTeamScope, showFallback, callback, name, concurrency, priority } = $s
  return (
    <>
      <div className={cls("rounded-lg border border-[var(--surface-edge)] p-4", props.className)}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.oauth.zhipu.title')}</p>
                  <p className="mt-1 text-xs surface-muted">{t('admin.accounts.oauth.zhipu.desc')}</p>
                </div>
                {polling.value ? <span className="shrink-0 rounded bg-amber-50/[0.15] px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                    data-testid="zhipu-link-polling">{t('admin.accounts.oauth.zhipu.waiting')}</span> : ready.value ? <span className="shrink-0 rounded bg-emerald-50/[0.15] px-2 py-0.5 text-xs text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                    data-testid="zhipu-link-ready">{ready.value.user.user_name || ready.value.user.user_email || ready.value.user.user_id}</span> : null}
              </div>
              {!capabilities.value?.enabled ? <p className="mt-3 text-xs surface-muted">{t('admin.accounts.oauth.zhipu.unavailable')}</p> : <Fragment>{expired.value ? <p className="mt-3 text-sm text-red-600" role="alert">{t('admin.accounts.oauth.zhipu.expired')}</p> : null}<div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.providerLabel')}</label>
                      <Select disabled={!!session.value}
                        data-testid="zhipu-link-provider"
                        searchable={false}
                        options={capabilities.value.providers.map(item => ({ value: item, label: t(`admin.accounts.oauth.zhipu.providers.${item}`) }))}
                        value={provider.value}
                        onChange={(v) => { if (v === 'bigmodel' || v === 'zai') provider.value = v }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.planLabel')}</label>
                      <Select disabled={!!session.value && !ready.value}
                        data-testid="zhipu-link-plan"
                        searchable={false}
                        options={planOptions.value}
                        value={planKind.value}
                        onChange={(v) => { if (v === 'individual-coding-plan' || v === 'team-coding-plan' || v === 'start-plan' || v === 'off-peak') planKind.value = v }} />
                    </div>
                  </div>{needsTeamScope.value ? <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="input-label">{t('admin.accounts.oauth.zhipu.teamOrganization')}</label>
                        <input className="input"
                          type="text"
                          data-testid="zhipu-link-team-org"
                          value={teamOrganization.value ?? ''}
                          onChange={($event: any) => { teamOrganization.value = $event.target.value }} />
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.oauth.zhipu.teamProject')}</label>
                        <input className="input"
                          type="text"
                          data-testid="zhipu-link-team-project"
                          value={teamProject.value ?? ''}
                          onChange={($event: any) => { teamProject.value = $event.target.value }} />
                      </div>
                      <p className="input-hint sm:col-span-2">{t('admin.accounts.oauth.zhipu.teamScopeHint')}</p>
                    </div> : null}{session.value ? <div className="mt-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <a className="btn btn-secondary btn-sm"
                          href={session.value.authorize_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="zhipu-link-open">{t('admin.accounts.oauth.zhipu.openAuthorize')}</a>
                        <button className="btn btn-secondary btn-sm" type="button" disabled={loading.value} onClick={pollNow}>{t('admin.accounts.oauth.zhipu.checkNow')}</button>
                        <button className="btn btn-secondary btn-sm" type="button" onClick={cancel}>{t('admin.accounts.oauth.zhipu.cancel')}</button>
                      </div>
                      <p className="break-all rounded surface-inset p-2 font-mono text-[11px] leading-relaxed surface-muted">{session.value.authorize_url}</p>
                      <p className="input-hint">{t('admin.accounts.oauth.zhipu.browserHint')}</p>
                    </div> : null}{!ready.value ? <div className="mt-3 space-y-2">
                      <button className="text-xs text-indigo-600 hover:underline dark:text-indigo-400 surface-control"
                        type="button"
                        onClick={() => showFallback.value = !showFallback.value}>
                        {showFallback.value ? t('admin.accounts.oauth.zhipu.hideFallback') : t('admin.accounts.oauth.zhipu.showFallback')}
                      </button>
                      {showFallback.value ? <div className="space-y-2">
                          <textarea className="input font-mono text-xs"
                            rows={2}
                            placeholder={t('admin.accounts.oauth.zhipu.fallbackPlaceholder')}
                            data-testid="zhipu-link-callback"
                            value={callback.value ?? ''}
                            onChange={($event: any) => { callback.value = $event.target.value }}></textarea>
                          <button className="btn btn-secondary btn-sm" type="button" disabled={loading.value || !session.value} onClick={submitCallback}>{t('admin.accounts.oauth.zhipu.fallbackSubmit')}</button>
                        </div> : null}
                    </div> : null}<div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-3">
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.name')}</label>
                      <input className="input"
                        type="text"
                        placeholder={t('admin.accounts.oauth.zhipu.namePlaceholder')}
                        value={name.value ?? ''}
                        onChange={($event: any) => { name.value = $event.target.value }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.concurrency')}</label>
                      <input className="input"
                        type="number"
                        min="1"
                        value={concurrency.value ?? ''}
                        onChange={($event: any) => { concurrency.value = toNumber($event.target.value) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.priority')}</label>
                      <input className="input"
                        type="number"
                        value={priority.value ?? ''}
                        onChange={($event: any) => { priority.value = toNumber($event.target.value) }} />
                    </div>
                  </div><div className="mt-3 flex flex-wrap items-center gap-3">
                    {!session.value ? <button className="btn btn-primary" type="button" disabled={loading.value} data-testid="zhipu-link-start" onClick={start}>
                        {loading.value ? t('admin.accounts.oauth.zhipu.starting') : t('admin.accounts.oauth.zhipu.start')}
                      </button> : <button className="btn btn-primary" type="button" disabled={loading.value || !ready.value} data-testid="zhipu-link-create" onClick={create}>{t('admin.accounts.oauth.zhipu.create')}</button>}
                    {ready.value ? <span className="text-xs text-emerald-600 dark:text-emerald-400">{t('admin.accounts.oauth.zhipu.authorized')}</span> : null}
                  </div>{error.value ? <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="zhipu-link-error">{error.value}</p> : null}</Fragment>}
            </div>
    </>
  )
}
