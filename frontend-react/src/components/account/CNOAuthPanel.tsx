/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/CNOAuthPanel.vue
import { useSetup, ref, computed, watch, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useCNOAuth } from '@/lib/vueCNOAuth'
import type { CNOAuthAccountInput, CNOAuthPlatform } from '@/api/admin/cnOAuth'
import { Select } from '@/components/common/Select'

interface Props { platform: CNOAuthPlatform; proxyId?: number; accountId?: number; accountInput?: CNOAuthAccountInput; initialRegion?: string 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CNOAuthPanel(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const { session, busy, failed, expired, start, advance, complete, cancel } = useCNOAuth(props.platform)
    const region = ref(props.initialRegion || 'cn')
    const callback = ref('')
    const label = computed(() => ({ deepseek: 'DeepSeek', kimi: 'Kimi', minimax: 'MiniMax', stepfun: 'StepFun' })[props.platform])
    const regionOptions = computed(() => [
      { value: 'cn', label: t('admin.accounts.oauth.domestic.cn') },
      { value: 'global', label: t('admin.accounts.oauth.domestic.international') }
    ])
    watch(() => props.proxyId, cancel)
    watch([session, expired], () => { if (!session.value.value || expired.value || session.value.value.status !== 'pending') callback.value = '' })
    watch([session, expired], () => {
      emit('ready-session', !expired.value && session.value.value?.status === 'ready' ? session.value.value.session_id : undefined)
    })
    async function startLogin() {
      callback.value = ''
      await start({ region: region.value, proxy_id: props.proxyId, account_id: props.accountId })
    }
    async function save() {
      const id = await complete(props.accountInput || {})
      if (id) emit('completed', id)
    }

    return { t, busy, startLogin, session, expired, advance, save, cancel, failed, label, regionOptions, region, callback }
  }, props)
  const { t, busy, startLogin, session, expired, advance, save, cancel, failed, label, regionOptions, region, callback } = $s
  return (
    <>
      <div className={cls("space-y-3 rounded-lg border border-[var(--surface-edge)] p-4", props.className)}
              data-testid="cn-oauth-panel">
              <p className="text-sm font-medium">{t('admin.accounts.oauth.domestic.title', { platform: label.value })}</p>
              <p className="input-hint">
                {t(props.platform === 'stepfun' ? 'admin.accounts.oauth.domestic.stepfunDescription' : 'admin.accounts.oauth.domestic.description')}
              </p>
              {!session.value ? <Fragment>{props.platform !== 'deepseek' ? <label className="block">
                      <span className="input-label">{t('admin.accounts.oauth.domestic.region')}</span>
                      <Select options={regionOptions.value}
                        searchable={false}
                        disabled={busy.value || (props.platform === 'stepfun' && !!props.accountId)}
                        value={region.value}
                        onChange={(v: any) => { region.value = v }} />
                    </label> : null}<button className="btn btn-secondary" type="button" disabled={busy.value} onClick={startLogin}>
                    {t(props.accountId ? 'admin.accounts.oauth.domestic.reauthorize' : 'admin.accounts.oauth.domestic.start')}
                  </button></Fragment> : <Fragment>{session.value.user_code ? <p className="font-mono text-lg" data-testid="cn-oauth-user-code">{session.value.user_code}</p> : null}{session.value.status === 'pending' && !expired.value ? <a className="btn btn-secondary" href={session.value.authorize_url} target="_blank" rel="noopener noreferrer">{t('admin.accounts.oauth.domestic.open')}</a> : null}{props.platform === 'deepseek' && session.value.status === 'pending' && !expired.value ? <Fragment><p className="input-hint">{t('admin.accounts.oauth.domestic.callbackHint')}</p><textarea className="input"
                        rows="3"
                        aria-label={t('admin.accounts.oauth.domestic.callback')}
                        placeholder={t('admin.accounts.oauth.domestic.callback')}
                        value={callback.value ?? ''}
                        onChange={($event: any) => { callback.value = $event.target.value }}></textarea><button className="btn btn-secondary"
                        type="button"
                        disabled={busy.value || !callback.value.trim()}
                        onClick={($event: any) => advance(callback.value.trim())}>{t('admin.accounts.oauth.domestic.exchange')}</button></Fragment> : null}{session.value.status === 'pending' && !expired.value ? <p className="input-hint" role="status">{t('admin.accounts.oauth.domestic.waiting')}</p> : null}{expired.value ? <p className="text-sm text-red-600" role="alert">{t('admin.accounts.oauth.domestic.expired')}</p> : null}<div className="flex gap-2">
                    {session.value.status === 'ready' ? <button className="btn btn-primary" type="button" disabled={busy.value || expired.value} onClick={save}>
                        {t(props.accountId ? 'admin.accounts.oauth.domestic.save' : 'admin.accounts.oauth.domestic.create')}
                      </button> : null}
                    <button className="btn btn-secondary" type="button" onClick={cancel}>{t('common.cancel')}</button>
                  </div></Fragment>}
              {failed.value ? <p className="text-sm text-red-600" role="alert">{t('admin.accounts.oauth.domestic.failed')}</p> : null}
            </div>
    </>
  )
}
