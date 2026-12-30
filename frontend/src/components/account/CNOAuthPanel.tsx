import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useCNOAuth } from '@/lib/cnOAuth'
import type { CNOAuthAccountInput, CNOAuthPlatform } from '@/api/admin/cnOAuth'
import { Select } from '@/components/common/Select'

interface Props { platform: CNOAuthPlatform; proxyId?: number; accountId?: number; accountInput?: CNOAuthAccountInput; initialRegion?: string
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const PLATFORM_LABELS: Record<CNOAuthPlatform, string> = { deepseek: 'DeepSeek', kimi: 'Kimi', minimax: 'MiniMax', stepfun: 'StepFun' }

export default function CNOAuthPanel(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const { session, busy, failed, expired, start, advance, complete, cancel } = useCNOAuth(props.platform)
  const [region, setRegion] = useState(props.initialRegion || 'cn')
  const [callback, setCallback] = useState('')
  const prevProxyId = useRef(props.proxyId)
  const mountedRef = useRef(false)
  const label = PLATFORM_LABELS[props.platform]
  const regionOptions = [
    { value: 'cn', label: t('admin.accounts.oauth.domestic.cn') },
    { value: 'global', label: t('admin.accounts.oauth.domestic.international') }
  ]

  useEffect(() => {
    if (prevProxyId.current !== props.proxyId) {
      prevProxyId.current = props.proxyId
      cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.proxyId])

  useEffect(() => {
    if (!session || expired || session.status !== 'pending') setCallback('')
  }, [session, expired])

  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return }
    emit('ready-session', !expired && session?.status === 'ready' ? session.session_id : undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, expired])

  async function startLogin() {
    setCallback('')
    await start({ region, proxy_id: props.proxyId, account_id: props.accountId })
  }
  async function save() {
    const id = await complete(props.accountInput || {})
    if (id) emit('completed', id)
  }

  return (
    <div className={cls("space-y-3 rounded-lg border border-[var(--surface-edge)] p-4", props.className)}
      data-testid="cn-oauth-panel">
      <p className="text-sm font-medium">{t('admin.accounts.oauth.domestic.title', { platform: label })}</p>
      <p className="input-hint">
        {t(props.platform === 'stepfun' ? 'admin.accounts.oauth.domestic.stepfunDescription' : 'admin.accounts.oauth.domestic.description')}
      </p>
      {!session ? <>{props.platform !== 'deepseek' ? <label className="block">
        <span className="input-label">{t('admin.accounts.oauth.domestic.region')}</span>
        <Select options={regionOptions}
          searchable={false}
          disabled={busy || (props.platform === 'stepfun' && !!props.accountId)}
          value={region}
          onChange={(v) => { if (typeof v === 'string') setRegion(v) }} />
      </label> : null}<button className="btn btn-secondary" type="button" disabled={busy} onClick={startLogin}>
        {t(props.accountId ? 'admin.accounts.oauth.domestic.reauthorize' : 'admin.accounts.oauth.domestic.start')}
      </button></> : <>{session.user_code ? <p className="font-mono text-lg" data-testid="cn-oauth-user-code">{session.user_code}</p> : null}{session.status === 'pending' && !expired ? <a className="btn btn-secondary" href={session.authorize_url} target="_blank" rel="noopener noreferrer">{t('admin.accounts.oauth.domestic.open')}</a> : null}{props.platform === 'deepseek' && session.status === 'pending' && !expired ? <><p className="input-hint">{t('admin.accounts.oauth.domestic.callbackHint')}</p><textarea className="input"
        rows={3}
        aria-label={t('admin.accounts.oauth.domestic.callback')}
        placeholder={t('admin.accounts.oauth.domestic.callback')}
        value={callback ?? ''}
        onChange={($event: any) => { setCallback($event.target.value) }}></textarea><button className="btn btn-secondary"
        type="button"
        disabled={busy || !callback.trim()}
        onClick={() => advance(callback.trim())}>{t('admin.accounts.oauth.domestic.exchange')}</button></> : null}{session.status === 'pending' && !expired ? <p className="input-hint" role="status">{t('admin.accounts.oauth.domestic.waiting')}</p> : null}{expired ? <p className="text-sm text-red-600" role="alert">{t('admin.accounts.oauth.domestic.expired')}</p> : null}<div className="flex gap-2">
        {session.status === 'ready' ? <button className="btn btn-primary" type="button" disabled={busy || expired} onClick={save}>
          {t(props.accountId ? 'admin.accounts.oauth.domestic.save' : 'admin.accounts.oauth.domestic.create')}
        </button> : null}
        <button className="btn btn-secondary" type="button" onClick={cancel}>{t('common.cancel')}</button>
      </div></>}
      {failed ? <p className="text-sm text-red-600" role="alert">{t('admin.accounts.oauth.domestic.failed')}</p> : null}
    </div>
  )
}
