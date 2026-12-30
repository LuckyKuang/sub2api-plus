/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useZhipuOAuth, zhipuPlanNeedsTeamScope } from '@/lib/useZhipuOAuth'
import type { ZhipuPlanKind, ZhipuProvider } from '@/api/admin/zhipu'
import { Select } from '@/components/common/Select'

interface Props { proxyId?: number
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ZhipuLinkPanel(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const { t } = useTranslation()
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

  const [provider, setProvider] = useState<ZhipuProvider>('bigmodel')
  const [planKind, setPlanKind] = useState<ZhipuPlanKind>('individual-coding-plan')
  const [teamOrganization, setTeamOrganization] = useState('')
  const [teamProject, setTeamProject] = useState('')
  const [name, setName] = useState('')
  const [concurrency, setConcurrency] = useState(3)
  const [priority, setPriority] = useState(0)
  const [callback, setCallback] = useState('')
  const [showFallback, setShowFallback] = useState(false)

  const needsTeamScope = zhipuPlanNeedsTeamScope(planKind)
  const planOptions = (() => {
    const current = capabilities
    return current?.plan_kinds.map(item => {
      const disabled = !current.supported_plan_kinds.includes(item)
      return {
        value: item,
        label: t(`admin.accounts.oauth.zhipu.plans.${item}`) + (disabled ? ` (${t('admin.accounts.oauth.zhipu.unsupported')})` : ''),
        disabled
      }
    }) ?? []
  })()

  useEffect(() => {
    void loadCapabilities()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const prevProxyIdRef = useRef(props.proxyId)
  useEffect(() => {
    if (prevProxyIdRef.current === props.proxyId) return
    prevProxyIdRef.current = props.proxyId
    cancelLink()
    setCallback('')
    setShowFallback(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.proxyId])

  async function start() {
    // startLink schedules the poll loop from the platform's own interval.
    await startLink(provider, props.proxyId)
  }

  async function pollNow() {
    await pollOnce()
  }

  async function submitCallback() {
    await exchangeLink(callback, props.proxyId)
  }

  function cancel() {
    cancelLink()
  }

  async function create() {
    // A team plan without its scope is rejected by the server with a specific
    // message, so the panel does not duplicate that validation.
    const ok = await createAccount({
      plan_kind: planKind,
      ...(needsTeamScope
        ? { team_organization: teamOrganization.trim(), team_project: teamProject.trim() }
        : {}),
      ...(name.trim() ? { name: name.trim() } : {}),
      concurrency,
      priority,
      ...(props.proxyId ? { proxy_id: props.proxyId } : {})
    })
    if (ok) {
      emit('created')
    }
  }

  return (
    <>
      <div className={cls("rounded-lg border border-[var(--surface-edge)] p-4", props.className)}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.oauth.zhipu.title')}</p>
                  <p className="mt-1 text-xs surface-muted">{t('admin.accounts.oauth.zhipu.desc')}</p>
                </div>
                {polling ? <span className="shrink-0 rounded bg-amber-50/[0.15] px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                    data-testid="zhipu-link-polling">{t('admin.accounts.oauth.zhipu.waiting')}</span> : ready ? <span className="shrink-0 rounded bg-emerald-50/[0.15] px-2 py-0.5 text-xs text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                    data-testid="zhipu-link-ready">{ready.user.user_name || ready.user.user_email || ready.user.user_id}</span> : null}
              </div>
              {!capabilities?.enabled ? <p className="mt-3 text-xs surface-muted">{t('admin.accounts.oauth.zhipu.unavailable')}</p> : <Fragment>{expired ? <p className="mt-3 text-sm text-red-600" role="alert">{t('admin.accounts.oauth.zhipu.expired')}</p> : null}<div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.providerLabel')}</label>
                      <Select disabled={!!session}
                        data-testid="zhipu-link-provider"
                        searchable={false}
                        options={capabilities.providers.map(item => ({ value: item, label: t(`admin.accounts.oauth.zhipu.providers.${item}`) }))}
                        value={provider}
                        onChange={(v) => { if (v === 'bigmodel' || v === 'zai') setProvider(v) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.planLabel')}</label>
                      <Select disabled={!!session && !ready}
                        data-testid="zhipu-link-plan"
                        searchable={false}
                        options={planOptions}
                        value={planKind}
                        onChange={(v) => { if (v === 'individual-coding-plan' || v === 'team-coding-plan' || v === 'start-plan' || v === 'off-peak') setPlanKind(v) }} />
                    </div>
                  </div>{needsTeamScope ? <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="input-label">{t('admin.accounts.oauth.zhipu.teamOrganization')}</label>
                        <input className="input"
                          type="text"
                          data-testid="zhipu-link-team-org"
                          value={teamOrganization ?? ''}
                          onChange={($event: any) => { setTeamOrganization($event.target.value) }} />
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.oauth.zhipu.teamProject')}</label>
                        <input className="input"
                          type="text"
                          data-testid="zhipu-link-team-project"
                          value={teamProject ?? ''}
                          onChange={($event: any) => { setTeamProject($event.target.value) }} />
                      </div>
                      <p className="input-hint sm:col-span-2">{t('admin.accounts.oauth.zhipu.teamScopeHint')}</p>
                    </div> : null}{session ? <div className="mt-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <a className="btn btn-secondary btn-sm"
                          href={session.authorize_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="zhipu-link-open">{t('admin.accounts.oauth.zhipu.openAuthorize')}</a>
                        <button className="btn btn-secondary btn-sm" type="button" disabled={loading} onClick={pollNow}>{t('admin.accounts.oauth.zhipu.checkNow')}</button>
                        <button className="btn btn-secondary btn-sm" type="button" onClick={cancel}>{t('admin.accounts.oauth.zhipu.cancel')}</button>
                      </div>
                      <p className="break-all rounded surface-inset p-2 font-mono text-[11px] leading-relaxed surface-muted">{session.authorize_url}</p>
                      <p className="input-hint">{t('admin.accounts.oauth.zhipu.browserHint')}</p>
                    </div> : null}{!ready ? <div className="mt-3 space-y-2">
                      <button className="text-xs text-indigo-600 hover:underline dark:text-indigo-400 surface-control"
                        type="button"
                        onClick={() => setShowFallback(!showFallback)}>
                        {showFallback ? t('admin.accounts.oauth.zhipu.hideFallback') : t('admin.accounts.oauth.zhipu.showFallback')}
                      </button>
                      {showFallback ? <div className="space-y-2">
                          <textarea className="input font-mono text-xs"
                            rows={2}
                            placeholder={t('admin.accounts.oauth.zhipu.fallbackPlaceholder')}
                            data-testid="zhipu-link-callback"
                            value={callback ?? ''}
                            onChange={($event: any) => { setCallback($event.target.value) }}></textarea>
                          <button className="btn btn-secondary btn-sm" type="button" disabled={loading || !session} onClick={submitCallback}>{t('admin.accounts.oauth.zhipu.fallbackSubmit')}</button>
                        </div> : null}
                    </div> : null}<div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-3">
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.name')}</label>
                      <input className="input"
                        type="text"
                        placeholder={t('admin.accounts.oauth.zhipu.namePlaceholder')}
                        value={name ?? ''}
                        onChange={($event: any) => { setName($event.target.value) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.concurrency')}</label>
                      <input className="input"
                        type="number"
                        min="1"
                        value={concurrency ?? ''}
                        onChange={($event: any) => { setConcurrency(Number($event.target.value)) }} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.oauth.zhipu.priority')}</label>
                      <input className="input"
                        type="number"
                        value={priority ?? ''}
                        onChange={($event: any) => { setPriority(Number($event.target.value)) }} />
                    </div>
                  </div><div className="mt-3 flex flex-wrap items-center gap-3">
                    {!session ? <button className="btn btn-primary" type="button" disabled={loading} data-testid="zhipu-link-start" onClick={start}>
                        {loading ? t('admin.accounts.oauth.zhipu.starting') : t('admin.accounts.oauth.zhipu.start')}
                      </button> : <button className="btn btn-primary" type="button" disabled={loading || !ready} data-testid="zhipu-link-create" onClick={create}>{t('admin.accounts.oauth.zhipu.create')}</button>}
                    {ready ? <span className="text-xs text-emerald-600 dark:text-emerald-400">{t('admin.accounts.oauth.zhipu.authorized')}</span> : null}
                  </div>{error ? <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="zhipu-link-error">{error}</p> : null}</Fragment>}
            </div>
    </>
  )
}
