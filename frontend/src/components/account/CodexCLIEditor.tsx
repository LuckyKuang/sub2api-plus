/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '@/types'
import { getCodexCLIRuntime, type CodexCLIRuntimeStatus } from '@/api/admin/codexCliRuntime'
import { accountOAuthOwnerSnapshot } from '@/utils/accountOAuthOwnerSnapshot'
import {
  getCodexCLIAccount,
  updateCodexCLIAccount,
  type CodexCLIAccountPatch,
  type CodexCLIAccountView,
  type CodexCLISecretName,
} from '@/api/admin/codexCli'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'

type SecretAction = 'keep' | 'replace' | 'clear'

interface PreparedSave {
  accountID: number
  generation: number
  payload: CodexCLIAccountPatch
}

interface Props { account: Account; active?: boolean; disabled?: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const SECRET_NAMES: CodexCLISecretName[] = ['access_token', 'refresh_token', 'id_token']

function computeEligible(account: Account) {
  const authModes = [account.credentials?.auth_mode, account.credentials?.openai_auth_mode]
    .map(value => String(value || '').trim().replace(/_/g, '').toLowerCase())
  return account.platform === 'openai' && ['oauth', 'apikey'].includes(account.type)
    && account.parent_account_id == null
    && !authModes.some(mode => ['agentidentity', 'personalaccesstoken', 'pat'].includes(mode))
    && !account.credentials?.agent_private_key
    && !account.credentials?.personal_access_token
}

export default function CodexCLIEditor(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = { ...props, active: props.active ?? true, disabled: props.disabled ?? false }
  const active = props.active ?? true
  const disabled = props.disabled ?? false

  const [secretActions, setSecretActions] = useState<Record<CodexCLISecretName, SecretAction>>({ access_token: 'keep', refresh_token: 'keep', id_token: 'keep' })
  const [secretValues, setSecretValues] = useState<Record<CodexCLISecretName, string>>({ access_token: '', refresh_token: '', id_token: '' })
  const [configTOML, setConfigTOML] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [workspaceID, setWorkspaceID] = useState('')
  const [view, setView] = useState<CodexCLIAccountView | null>(null)
  const [runtime, setRuntime] = useState<CodexCLIRuntimeStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [errorKey, setErrorKey] = useState('')
  const generationRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  const eligible = computeEligible(props.account)
  const eligibleRef = useRef(eligible)
  eligibleRef.current = eligible
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const configRef = useRef(configTOML)
  configRef.current = configTOML
  const workspaceRef = useRef(workspaceID)
  workspaceRef.current = workspaceID
  const viewRef = useRef(view)
  viewRef.current = view
  const runtimeRef = useRef(runtime)
  runtimeRef.current = runtime
  const secretActionsRef = useRef(secretActions)
  secretActionsRef.current = secretActions
  const secretValuesRef = useRef(secretValues)
  secretValuesRef.current = secretValues

  const secretActionOptions = [
    { value: 'keep', label: t('codexCli.account.keep') },
    { value: 'replace', label: t('codexCli.account.replace') },
    { value: 'clear', label: t('codexCli.account.clear') },
  ]

  const resetSecrets = useCallback(() => {
    setSecretActions({ access_token: 'keep', refresh_token: 'keep', id_token: 'keep' })
    setSecretValues({ access_token: '', refresh_token: '', id_token: '' })
  }, [])

  const applyView = useCallback((next: CodexCLIAccountView) => {
    setView(next)
    setEnabled(next.enabled)
    setConfigTOML(next.config_toml)
    setWorkspaceID(next.auth.tokens.account_id || '')
    setErrorKey('')
    resetSecrets()
  }, [resetSecrets])

  const load = useCallback(async () => {
    const current = ++generationRef.current
    controllerRef.current?.abort()
    controllerRef.current = null
    setView(null)
    setRuntime(null)
    setEnabled(false)
    setConfigTOML('')
    setWorkspaceID('')
    resetSecrets()
    setErrorKey('')
    setLoadFailed(false)
    setSaving(false)
    setLoading(false)
    if (!propsRef.current.active || !eligibleRef.current) return
    const accountID = propsRef.current.account.id
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    try {
      const [accountResult, runtimeResult] = await Promise.allSettled([
        getCodexCLIAccount(accountID, { signal: controller.signal }),
        getCodexCLIRuntime(),
      ])
      if (current !== generationRef.current || !propsRef.current.active || accountID !== propsRef.current.account.id) return
      setRuntime(runtimeResult.status === 'fulfilled' ? runtimeResult.value : null)
      if (accountResult.status === 'rejected') throw accountResult.reason
      applyView(accountResult.value)
    } catch {
      if (current === generationRef.current && propsRef.current.active) setLoadFailed(true)
    } finally {
      if (current === generationRef.current) setLoading(false)
    }
  }, [applyView, resetSecrets])

  const prepareSave = useCallback((): PreparedSave | null => {
    setErrorKey('')
    const p = propsRef.current
    const currentView = viewRef.current
    const currentRuntime = runtimeRef.current
    if (!eligibleRef.current || !p.active || !currentRuntime?.bridge_enabled || !currentView) return null
    if (enabledRef.current && !currentView.enabled && !currentRuntime?.execution_available) {
      setErrorKey('codexCli.account.runtimeUnavailable')
      throw new Error(tRef.current('codexCli.account.runtimeUnavailable'))
    }
    const tokens: NonNullable<NonNullable<CodexCLIAccountPatch['auth']>['tokens']> = {}
    if (p.account.type === 'oauth' && workspaceRef.current !== currentView.auth.tokens.account_id) tokens.account_id = workspaceRef.current.trim() || null
    for (const name of p.account.type === 'oauth' ? SECRET_NAMES : []) {
      if (secretActionsRef.current[name] === 'replace') {
        if (!secretValuesRef.current[name].trim()) {
          setErrorKey('codexCli.account.replacementRequired')
          throw new Error(tRef.current('codexCli.account.replacementRequired'))
        }
        tokens[name] = secretValuesRef.current[name].trim()
      } else if (secretActionsRef.current[name] === 'clear') {
        tokens[name] = null
      }
    }
    if (enabledRef.current === currentView.enabled && configRef.current === currentView.config_toml && Object.keys(tokens).length === 0) return null
    if (!/^[0-9a-f]{64}$/.test(currentView.expected_owner)) {
      setErrorKey('codexCli.account.ownerChanged')
      throw new Error(tRef.current('codexCli.account.ownerChanged'))
    }
    return {
      accountID: p.account.id,
      generation: generationRef.current,
      payload: {
        expected_owner: currentView.expected_owner,
        ...(enabledRef.current !== currentView.enabled ? { enabled: enabledRef.current } : {}),
        config_toml: configRef.current,
        ...(Object.keys(tokens).length ? { auth: { auth_mode: 'chatgpt', tokens } } : {}),
      },
    }
  }, [])

  const save = useCallback(async (prepared: PreparedSave) => {
    if (prepared.generation !== generationRef.current || prepared.accountID !== propsRef.current.account.id || !propsRef.current.active) {
      throw new Error(tRef.current('codexCli.account.ownerChanged'))
    }
    setSaving(true)
    setErrorKey('')
    try {
      const next = await updateCodexCLIAccount(prepared.accountID, prepared.payload)
      if (prepared.generation === generationRef.current && prepared.accountID === propsRef.current.account.id && propsRef.current.active) applyView(next)
      return next
    } catch {
      if (prepared.generation === generationRef.current && propsRef.current.active) setErrorKey('codexCli.account.saveFailed')
      throw new Error(tRef.current('codexCli.account.saveFailed'))
    } finally {
      if (prepared.generation === generationRef.current) setSaving(false)
    }
  }, [applyView])

  const ownerSnapshot = accountOAuthOwnerSnapshot(props.account)
  useEffect(() => {
    void load()
  }, [active, ownerSnapshot, eligible, load])

  useEffect(() => () => {
    generationRef.current += 1
    controllerRef.current?.abort()
  }, [])

  useImperativeHandle((props as any).ref, () => ({
    prepareSave,
    save,
    get enabled() { return enabledRef.current },
    get runtime() { return runtimeRef.current },
  }), [prepareSave, save])

  return (
    <>
      {eligible && active && runtime?.bridge_enabled ? <section className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="codex-cli-editor">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="input-label mb-0">{t('codexCli.account.title')}</h3>
            <p className="input-hint">{t('codexCli.account.taskModeHint')}</p>
          </div>
          <Toggle disabled={disabled || saving || loading || !view || (!enabled && !runtime?.execution_available)}
            aria-label={t('codexCli.account.title')}
            data-testid="codex-cli-mode"
            modelValue={enabled}
            onChange={(v: any) => setEnabled(v)} />
        </div>
        {loading ? <p className="text-sm surface-muted" role="status">{t('common.loading')}</p> : loadFailed ? <div className="space-y-2">
          <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t('codexCli.account.loadFailed')}</p>
          <button className="btn btn-secondary btn-sm" type="button" disabled={disabled} onClick={load}>{t('codexCli.account.retry')}</button>
        </div> : view ? <Fragment>{!runtime?.execution_available ? <p className="text-xs text-amber-700 dark:text-amber-300" role="status">{t('codexCli.account.runtimeUnavailable')}</p> : null}<div>
          <label className="input-label" htmlFor={`codex-cli-config-${props.account.id}`}>config.toml</label>
          <textarea className="input font-mono text-xs"
            id={`codex-cli-config-${props.account.id}`}
            disabled={disabled || saving}
            rows={7}
            spellCheck="false"
            data-testid="codex-cli-config"
            value={configTOML ?? ''}
            onChange={($event: any) => setConfigTOML($event.target.value)}></textarea>
          <p className="input-hint">{t('codexCli.account.configHint')}</p>
        </div>{props.account.type === 'oauth' ? <div className="space-y-3">
          <h4 className="input-label mb-0">{t('codexCli.account.authTitle')}</h4>
          <p className="input-hint">{t('codexCli.account.authHint')}</p>
          <div>
            <label className="input-label" htmlFor={`codex-cli-account-${props.account.id}`}>{t('codexCli.account.workspace')}</label>
            <input className="input"
              id={`codex-cli-account-${props.account.id}`}
              disabled={disabled || saving}
              type="text"
              autoComplete="off"
              data-testid="codex-cli-workspace"
              value={workspaceID ?? ''}
              onChange={($event: any) => setWorkspaceID($event.target.value)} />
          </div>
          {SECRET_NAMES.map((secret) => (<div className="space-y-2" key={secret}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="input-label mb-0" htmlFor={`codex-cli-${secret}-action-${props.account.id}`}>{secret}</label>
              <span className="text-xs surface-muted" data-testid={`codex-cli-${secret}-status`}>
                {view?.auth_status[`has_${secret}`] ? t('codexCli.account.configured') : t('codexCli.account.notConfigured')}
              </span>
            </div>
            <Select id={`codex-cli-${secret}-action-${props.account.id}`}
              options={secretActionOptions}
              disabled={disabled || saving}
              searchable={false}
              aria-label={t('codexCli.account.secretAction', { name: secret })}
              data-testid={`codex-cli-${secret}-action`}
              value={secretActions[secret]}
              onChange={(v) => {
                setSecretValues(prev => ({ ...prev, [secret]: '' }))
                if (v === 'keep' || v === 'replace' || v === 'clear') setSecretActions(prev => ({ ...prev, [secret]: v }))
              }} />
            {secretActions[secret] === 'replace' ? <input className="input font-mono text-xs"
              id={`codex-cli-${secret}-${props.account.id}`}
              disabled={disabled || saving}
              aria-label={secret}
              type="password"
              autoComplete="new-password"
              spellCheck="false"
              data-1p-ignore
              data-lpignore="true"
              data-bwignore="true"
              data-testid={`codex-cli-${secret}-value`}
              value={secretValues[secret] ?? ''}
              onChange={($event: any) => { const value = $event.target.value; setSecretValues(prev => ({ ...prev, [secret]: value })) }} /> : null}
          </div>))}
        </div> : null}<p className="input-hint">{t('codexCli.account.saveHint')}</p>{errorKey ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t(errorKey)}</p> : null}</Fragment> : null}
      </section> : null}
    </>
  )
}
