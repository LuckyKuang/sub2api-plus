import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCodexCLIRuntime, type CodexCLIRuntimeStatus } from '@/api/admin/codexCliRuntime'
import { Toggle } from '@/components/common/Toggle'

interface Props { enabled: boolean; configToml: string; disabled?: boolean; active: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CodexCLICreateSettings(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const [runtime, setRuntime] = useState<CodexCLIRuntimeStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [errorKey, setErrorKey] = useState('')
  const generation = useRef(0)
  const propsRef = useRef(props)
  propsRef.current = props

  useEffect(() => {
    const current = ++generation.current
    setRuntime(null)
    setErrorKey('')
    setChecking(props.active)
    if (!props.active) return
    void (async () => {
      try {
        const next = await getCodexCLIRuntime()
        if (current === generation.current) {
          setRuntime(next)
          if (next.bridge_enabled && next.default_config_toml && !propsRef.current.configToml.trim()) {
            emit('initialize:configToml', next.default_config_toml)
          }
        }
      } catch {
        // Keep credentials and configuration local; the server validates readiness again on creation.
      } finally {
        if (current === generation.current) setChecking(false)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.active])
  useEffect(() => () => { generation.current += 1 }, [])

  const prepareCreate = useCallback(() => {
    setErrorKey('')
    if (!props.active || !runtime?.bridge_enabled) return null
    if (props.enabled && !runtime?.execution_available) {
      setErrorKey('codexCli.account.runtimeUnavailable')
      throw new Error(tRef.current('codexCli.account.runtimeUnavailable'))
    }
    return { enabled: props.enabled, config_toml: props.configToml }
  }, [props.active, props.enabled, props.configToml, runtime])

  useImperativeHandle((props as any).ref, () => ({ prepareCreate }), [prepareCreate])

  return (
    props.active && runtime?.bridge_enabled ? <section className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="codex-cli-create-settings">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="input-label mb-0">{t('codexCli.account.title')}</h3>
          <p className="input-hint">{t('codexCli.account.taskModeHint')}</p>
        </div>
        <Toggle modelValue={props.enabled}
          disabled={props.disabled || checking || (!props.enabled && !runtime?.execution_available)}
          aria-label={t('codexCli.account.title')}
          data-testid="codex-cli-create-mode"
          onChange={(value: boolean) => emit('update:enabled', value)} />
      </div>
      {checking ? <p className="input-hint" role="status">{t('common.loading')}</p> : !runtime?.execution_available ? <p className="input-hint" role="status">{t('codexCli.account.runtimeUnavailable')}</p> : null}
      <div>
        <label className="input-label" htmlFor="create-codex-cli-config">config.toml</label>
        <textarea className="input font-mono text-xs"
          id="create-codex-cli-config"
          value={props.configToml}
          disabled={props.disabled}
          rows={7}
          spellCheck="false"
          data-testid="codex-cli-create-config"
          onInput={($event: any) => emit('update:configToml', ($event.target as HTMLTextAreaElement).value)}></textarea>
        <p className="input-hint">{t('codexCli.account.configHint')}</p>
        <p className="input-hint">{t('codexCli.account.createHint')}</p>
      </div>
      {errorKey ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t(errorKey)}</p> : null}
    </section> : null
  )
}
