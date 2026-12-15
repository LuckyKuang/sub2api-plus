/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/CodexCLICreateSettings.vue
import { useSetup, ref, watch, onBeforeUnmount, useI18n } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'
import { getCodexCLIRuntime, type CodexCLIRuntimeStatus } from '@/api/admin/codexCliRuntime'
import { Toggle } from '@/components/common/Toggle'

interface Props { enabled: boolean; configToml: string; disabled?: boolean; active: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CodexCLICreateSettings(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const runtime = ref<CodexCLIRuntimeStatus | null>(null)
    const checking = ref(false)
    const errorKey = ref('')
    let generation = 0
    watch(() => props.active, async active => {
      const current = ++generation
      runtime.value = null
      errorKey.value = ''
      checking.value = active
      if (!active) return
      try {
        const next = await getCodexCLIRuntime()
        if (current === generation) {
          runtime.value = next
          if (next.bridge_enabled && next.default_config_toml && !props.configToml.trim()) {
            emit('initialize:configToml', next.default_config_toml)
          }
        }
      } catch {
        // Keep credentials and configuration local; the server validates readiness again on creation.
      } finally {
        if (current === generation) checking.value = false
      }
    }, { immediate: true })
    onBeforeUnmount(() => { generation += 1 })

    function prepareCreate() {
      errorKey.value = ''
      if (!props.active || !runtime.value?.bridge_enabled) return null
      if (props.enabled && !runtime.value?.execution_available) {
        errorKey.value = 'codexCli.account.runtimeUnavailable'
        throw new Error(t(errorKey.value))
      }
      return { enabled: props.enabled, config_toml: props.configToml }
    }


    const $expose = { prepareCreate }
    return { t, checking, runtime, errorKey, $expose }
  }, props)
  const { t, checking, runtime, errorKey } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [])
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      {props.active && runtime.value?.bridge_enabled ? <section className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="codex-cli-create-settings">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="input-label mb-0">{t('codexCli.account.title')}</h3>
                    <p className="input-hint">{t('codexCli.account.taskModeHint')}</p>
                  </div>
                  <Toggle modelValue={props.enabled}
                    disabled={props.disabled || checking.value || (!props.enabled && !runtime.value?.execution_available)}
                    aria-label={t('codexCli.account.title')}
                    data-testid="codex-cli-create-mode"
                    onUpdateModelValue={($event: any) => $emit('update:enabled', $event)} />
                </div>
                {checking.value ? <p className="input-hint" role="status">{t('common.loading')}</p> : !runtime.value?.execution_available ? <p className="input-hint" role="status">{t('codexCli.account.runtimeUnavailable')}</p> : null}
                <div>
                  <label className="input-label" htmlFor="create-codex-cli-config">config.toml</label>
                  <textarea className="input font-mono text-xs"
                    id="create-codex-cli-config"
                    value={props.configToml}
                    disabled={props.disabled}
                    rows="7"
                    spellCheck="false"
                    data-testid="codex-cli-create-config"
                    onInput={($event: any) => $emit('update:configToml', ($event.target as HTMLTextAreaElement).value)}></textarea>
                  <p className="input-hint">{t('codexCli.account.configHint')}</p>
                  <p className="input-hint">{t('codexCli.account.createHint')}</p>
                </div>
                {errorKey.value ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t(errorKey.value)}</p> : null}
              </section> : null}
    </>
  )
}
