/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/CodexCLIEditor.vue
import { useSetup, ref, reactive, computed, watch, onBeforeUnmount, useI18n, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'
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

export default function CodexCLIEditor(rawProps: Props) {
  const props = withDefaults(rawProps, {
  active: true,
  disabled: false,
})
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const secretNames: CodexCLISecretName[] = ['access_token', 'refresh_token', 'id_token']

    const secretActions = reactive<Record<CodexCLISecretName, SecretAction>>({ access_token: 'keep', refresh_token: 'keep', id_token: 'keep' })
    const secretValues = reactive<Record<CodexCLISecretName, string>>({ access_token: '', refresh_token: '', id_token: '' })
    const configTOML = ref('')
    const enabled = ref(false)
    const workspaceID = ref('')
    const view = ref<CodexCLIAccountView | null>(null)
    const runtime = ref<CodexCLIRuntimeStatus | null>(null)
    const loading = ref(false)
    const saving = ref(false)
    const loadFailed = ref(false)
    const errorKey = ref('')
    let generation = 0
    let controller: AbortController | null = null

    const eligible = computed(() => {
      const authModes = [props.account.credentials?.auth_mode, props.account.credentials?.openai_auth_mode]
        .map(value => String(value || '').trim().replace(/_/g, '').toLowerCase())
      return props.account.platform === 'openai' && ['oauth', 'apikey'].includes(props.account.type)
        && props.account.parent_account_id == null
        && !authModes.some(mode => ['agentidentity', 'personalaccesstoken', 'pat'].includes(mode))
        && !props.account.credentials?.agent_private_key
        && !props.account.credentials?.personal_access_token
    })
    const secretActionOptions = computed(() => [
      { value: 'keep', label: t('codexCli.account.keep') },
      { value: 'replace', label: t('codexCli.account.replace') },
      { value: 'clear', label: t('codexCli.account.clear') },
    ])

    function resetSecrets() {
      for (const name of secretNames) {
        secretActions[name] = 'keep'
        secretValues[name] = ''
      }
    }

    function applyView(next: CodexCLIAccountView) {
      view.value = next
      enabled.value = next.enabled
      configTOML.value = next.config_toml
      workspaceID.value = next.auth.tokens.account_id || ''
      errorKey.value = ''
      resetSecrets()
    }

    async function load() {
      const current = ++generation
      controller?.abort()
      controller = null
      view.value = null
      runtime.value = null
      enabled.value = false
      configTOML.value = ''
      workspaceID.value = ''
      resetSecrets()
      errorKey.value = ''
      loadFailed.value = false
      saving.value = false
      loading.value = false
      if (!props.active || !eligible.value) return
      const accountID = props.account.id
      controller = new AbortController()
      loading.value = true
      try {
        const [accountResult, runtimeResult] = await Promise.allSettled([
          getCodexCLIAccount(accountID, { signal: controller.signal }),
          getCodexCLIRuntime(),
        ])
        if (current !== generation || !props.active || accountID !== props.account.id) return
        runtime.value = runtimeResult.status === 'fulfilled' ? runtimeResult.value : null
        if (accountResult.status === 'rejected') throw accountResult.reason
        applyView(accountResult.value)
      } catch {
        if (current === generation && props.active) loadFailed.value = true
      } finally {
        if (current === generation) loading.value = false
      }
    }

    function prepareSave(): PreparedSave | null {
      errorKey.value = ''
      if (!eligible.value || !props.active || !runtime.value?.bridge_enabled || !view.value) return null
      if (enabled.value && !view.value.enabled && !runtime.value?.execution_available) {
        errorKey.value = 'codexCli.account.runtimeUnavailable'
        throw new Error(t(errorKey.value))
      }
      const tokens: NonNullable<NonNullable<CodexCLIAccountPatch['auth']>['tokens']> = {}
      if (props.account.type === 'oauth' && workspaceID.value !== view.value.auth.tokens.account_id) tokens.account_id = workspaceID.value.trim() || null
      for (const name of props.account.type === 'oauth' ? secretNames : []) {
        if (secretActions[name] === 'replace') {
          if (!secretValues[name].trim()) {
            errorKey.value = 'codexCli.account.replacementRequired'
            throw new Error(t(errorKey.value))
          }
          tokens[name] = secretValues[name].trim()
        } else if (secretActions[name] === 'clear') {
          tokens[name] = null
        }
      }
      if (enabled.value === view.value.enabled && configTOML.value === view.value.config_toml && Object.keys(tokens).length === 0) return null
      if (!/^[0-9a-f]{64}$/.test(view.value.expected_owner)) {
        errorKey.value = 'codexCli.account.ownerChanged'
        throw new Error(t(errorKey.value))
      }
      return {
        accountID: props.account.id,
        generation,
        payload: {
          expected_owner: view.value.expected_owner,
          ...(enabled.value !== view.value.enabled ? { enabled: enabled.value } : {}),
          config_toml: configTOML.value,
          ...(Object.keys(tokens).length ? { auth: { auth_mode: 'chatgpt', tokens } } : {}),
        },
      }
    }

    async function save(prepared: PreparedSave) {
      if (prepared.generation !== generation || prepared.accountID !== props.account.id || !props.active) {
        throw new Error(t('codexCli.account.ownerChanged'))
      }
      saving.value = true
      errorKey.value = ''
      try {
        const next = await updateCodexCLIAccount(prepared.accountID, prepared.payload)
        if (prepared.generation === generation && prepared.accountID === props.account.id && props.active) applyView(next)
        return next
      } catch {
        if (prepared.generation === generation && props.active) errorKey.value = 'codexCli.account.saveFailed'
        throw new Error(t('codexCli.account.saveFailed'))
      } finally {
        if (prepared.generation === generation) saving.value = false
      }
    }

    watch(
      [() => props.active, () => accountOAuthOwnerSnapshot(props.account), () => eligible.value],
      load,
      { immediate: true, flush: 'sync' },
    )
    onBeforeUnmount(() => {
      generation += 1
      controller?.abort()
      resetSecrets()
    })


    const $expose = { prepareSave, save, get enabled() { return enabled.value }, get runtime() { return runtime.value } }
    return { t, load, secretNames, secretValues, secretActions, saving, loading, view, enabled, runtime, loadFailed, configTOML, workspaceID, secretActionOptions, errorKey, eligible, $expose }
  }, props)
  const { t, load, secretNames, secretValues, secretActions, saving, loading, view, enabled, runtime, loadFailed, configTOML, workspaceID, secretActionOptions, errorKey, eligible } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [])
  return (
    <>
      {eligible.value && props.active && runtime.value?.bridge_enabled ? <section className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="codex-cli-editor">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="input-label mb-0">{t('codexCli.account.title')}</h3>
                    <p className="input-hint">{t('codexCli.account.taskModeHint')}</p>
                  </div>
                  <Toggle disabled={props.disabled || saving.value || loading.value || !view.value || (!enabled.value && !runtime.value?.execution_available)}
                    aria-label={t('codexCli.account.title')}
                    data-testid="codex-cli-mode"
                    modelValue={enabled.value}
                    onChange={(v: any) => { enabled.value = v }} />
                </div>
                {loading.value ? <p className="text-sm surface-muted" role="status">{t('common.loading')}</p> : loadFailed.value ? <div className="space-y-2">
                    <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t('codexCli.account.loadFailed')}</p>
                    <button className="btn btn-secondary btn-sm" type="button" disabled={props.disabled} onClick={load}>{t('codexCli.account.retry')}</button>
                  </div> : view.value ? <Fragment>{!runtime.value?.execution_available ? <p className="text-xs text-amber-700 dark:text-amber-300" role="status">{t('codexCli.account.runtimeUnavailable')}</p> : null}<div>
                      <label className="input-label" htmlFor={`codex-cli-config-${props.account.id}`}>config.toml</label>
                      <textarea className="input font-mono text-xs"
                        id={`codex-cli-config-${props.account.id}`}
                        disabled={props.disabled || saving.value}
                        rows="7"
                        spellCheck="false"
                        data-testid="codex-cli-config"
                        value={configTOML.value ?? ''}
                        onChange={($event: any) => { configTOML.value = $event.target.value }}></textarea>
                      <p className="input-hint">{t('codexCli.account.configHint')}</p>
                    </div>{props.account.type === 'oauth' ? <div className="space-y-3">
                        <h4 className="input-label mb-0">{t('codexCli.account.authTitle')}</h4>
                        <p className="input-hint">{t('codexCli.account.authHint')}</p>
                        <div>
                          <label className="input-label" htmlFor={`codex-cli-account-${props.account.id}`}>{t('codexCli.account.workspace')}</label>
                          <input className="input"
                            id={`codex-cli-account-${props.account.id}`}
                            disabled={props.disabled || saving.value}
                            type="text"
                            autoComplete="off"
                            data-testid="codex-cli-workspace"
                            value={workspaceID.value ?? ''}
                            onChange={($event: any) => { workspaceID.value = $event.target.value }} />
                        </div>
                        {vFor(secretNames, (secret) => (<div className="space-y-2" key={secret}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="input-label mb-0" htmlFor={`codex-cli-${secret}-action-${props.account.id}`}>{secret}</label>
                              <span className="text-xs surface-muted" data-testid={`codex-cli-${secret}-status`}>
                                {view.value.auth_status[`has_${secret}`] ? t('codexCli.account.configured') : t('codexCli.account.notConfigured')}
                              </span>
                            </div>
                            <Select id={`codex-cli-${secret}-action-${props.account.id}`}
                              options={secretActionOptions.value}
                              disabled={props.disabled || saving.value}
                              searchable={false}
                              aria-label={t('codexCli.account.secretAction', { name: secret })}
                              data-testid={`codex-cli-${secret}-action`}
                              onUpdateModelValue={($event: any) => secretValues[secret] = ''}
                              value={secretActions[secret]}
                              onChange={(v: any) => { secretActions[secret] = v }} />
                            {secretActions[secret] === 'replace' ? <input className="input font-mono text-xs"
                                id={`codex-cli-${secret}-${props.account.id}`}
                                disabled={props.disabled || saving.value}
                                aria-label={secret}
                                type="password"
                                autoComplete="new-password"
                                spellCheck="false"
                                data-1p-ignore
                                data-lpignore="true"
                                data-bwignore="true"
                                data-testid={`codex-cli-${secret}-value`}
                                value={secretValues[secret] ?? ''}
                                onChange={($event: any) => { secretValues[secret] = $event.target.value }} /> : null}
                          </div>))}
                      </div> : null}<p className="input-hint">{t('codexCli.account.saveHint')}</p>{errorKey.value ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t(errorKey.value)}</p> : null}</Fragment> : null}
              </section> : null}
    </>
  )
}
