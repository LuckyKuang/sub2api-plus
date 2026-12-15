// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/settings/CodexCLIRuntimeSettings.vue
import { useSetup, ref, computed, onMounted, onBeforeUnmount, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { getCodexCLIRuntime, installCodexCLI, updateCodexCLIBridge, type CodexCLIRuntimeStatus } from '@/api/admin/codexCliRuntime'
import { Toggle } from '@/components/common/Toggle'

export default function CodexCLIRuntimeSettings(props: any) {
  const $s = useSetup((props: any) => {


    const { t } = useI18n()
    const status = ref<CodexCLIRuntimeStatus | null>(null)
    const checking = ref(false)
    const installing = ref(false)
    const savingBridge = ref(false)
    const bridgeEnabled = ref(false)
    const bridgeSaved = ref(false)
    const errorKey = ref('')
    const installedSuccessfully = ref(false)
    let generation = 0
    const busy = computed(() => checking.value || installing.value || savingBridge.value)
    const ready = computed(() => errorKey.value !== 'codexCliRuntime.checkFailed' && status.value?.execution_available
      && status.value.installed && status.value.version_match && status.value.source_verified)
    const sourceLabel = computed(() => {
      if (status.value?.source === 'managed') return t('codexCliRuntime.managed')
      if (status.value?.source === 'system') return t('codexCliRuntime.system')
      return t('codexCliRuntime.noSource')
    })
    const reasonLabel = computed(() => {
      const code = status.value?.unavailable_code
      if (code === 'not_installed') return t('codexCliRuntime.notInstalledHint')
      if (code === 'version_mismatch') return t('codexCliRuntime.versionMismatch')
      if (code === 'unsupported_platform') return t('codexCliRuntime.unsupportedPlatform')
      if (code === 'source_unverified') return t('codexCliRuntime.sourceUnverified')
      if (code === 'integrity_check_failed') return t('codexCliRuntime.integrityFailed')
      if (code === 'host_configuration_conflict') return t('codexCliRuntime.hostConfigurationConflict')
      if (code === 'host_configuration_check_failed') return t('codexCliRuntime.hostConfigurationCheckFailed')
      return t('codexCliRuntime.detectionFailed')
    })

    async function refresh() {
      if (busy.value) return
      const current = ++generation
      checking.value = true
      errorKey.value = ''
      installedSuccessfully.value = false
      bridgeSaved.value = false
      try {
        const next = await getCodexCLIRuntime()
        if (current === generation) {
          status.value = next
          bridgeEnabled.value = next.bridge_enabled
        }
      } catch {
        if (current === generation) errorKey.value = 'codexCliRuntime.checkFailed'
      } finally {
        if (current === generation) checking.value = false
      }
    }

    async function install() {
      if (busy.value || !status.value?.can_install || ready.value || errorKey.value === 'codexCliRuntime.checkFailed') return
      const current = ++generation
      installing.value = true
      errorKey.value = ''
      installedSuccessfully.value = false
      bridgeSaved.value = false
      try {
        const next = await installCodexCLI()
        if (current !== generation) return
        status.value = next
        bridgeEnabled.value = next.bridge_enabled
        if (next.execution_available && next.installed && next.version_match && next.source_verified) {
          installedSuccessfully.value = true
        } else {
          errorKey.value = 'codexCliRuntime.installFailed'
        }
      } catch {
        if (current === generation) errorKey.value = 'codexCliRuntime.installFailed'
      } finally {
        if (current === generation) installing.value = false
      }
    }

    async function saveBridge() {
      if (busy.value || !status.value || bridgeEnabled.value === status.value.bridge_enabled || (bridgeEnabled.value && !ready.value)) return
      const current = ++generation
      const requested = bridgeEnabled.value
      savingBridge.value = true
      bridgeSaved.value = false
      errorKey.value = ''
      installedSuccessfully.value = false
      try {
        const next = await updateCodexCLIBridge(requested)
        if (current !== generation) return
        status.value = next
        bridgeEnabled.value = next.bridge_enabled
        bridgeSaved.value = true
      } catch {
        if (current === generation) errorKey.value = 'codexCliRuntime.bridgeSaveFailed'
      } finally {
        if (current === generation) savingBridge.value = false
      }
    }

    onMounted(refresh)
    onBeforeUnmount(() => { generation += 1 })

    return { t, saveBridge, refresh, install, checking, status, sourceLabel, ready, bridgeEnabled, busy, reasonLabel, errorKey, installedSuccessfully, bridgeSaved, savingBridge, installing }
  }, props)
  const { t, saveBridge, refresh, install, checking, status, sourceLabel, ready, bridgeEnabled, busy, reasonLabel, errorKey, installedSuccessfully, bridgeSaved, savingBridge, installing } = $s
  return (
    <>
      <section className={cls("space-y-4 rounded-lg border border-[var(--surface-edge)] p-4", props.className)}
              data-testid="codex-cli-runtime-settings">
              <div>
                <h3 className="text-sm font-semibold">{t('codexCliRuntime.title')}</h3>
                <p className="mt-1 text-xs surface-muted">{t('codexCliRuntime.description')}</p>
              </div>
              <p className="text-xs surface-muted">{t('codexCliRuntime.taskHint')}</p>
              <p className="text-xs text-amber-700 dark:text-amber-300">{t('codexCliRuntime.permissionsHint')}</p>
              {checking.value ? <p className="text-sm surface-muted" role="status">{t('codexCliRuntime.checking')}</p> : null}
              {status.value ? <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
                  <dt className="surface-muted">{t('codexCliRuntime.targetVersion')}</dt>
                  <dd className="font-mono" data-testid="codex-cli-target-version">{status.value.target_version}</dd>
                  <dt className="surface-muted">{t('codexCliRuntime.installedVersion')}</dt>
                  <dd className="font-mono" data-testid="codex-cli-installed-version">
                    {status.value.installed_version || t(status.value.installed ? 'codexCliRuntime.versionUnavailable' : 'codexCliRuntime.notInstalled')}
                  </dd>
                  <dt className="surface-muted">{t('codexCliRuntime.source')}</dt>
                  <dd data-testid="codex-cli-runtime-source">{sourceLabel.value}</dd>
                  <dt className="surface-muted">{t('codexCliRuntime.verified')}</dt>
                  <dd>{status.value.source_verified ? t('codexCliRuntime.yes') : t('codexCliRuntime.no')}</dd>
                  <dt className="surface-muted">{t('codexCliRuntime.path')}</dt>
                  <dd className="break-all font-mono text-xs" data-testid="codex-cli-runtime-path">{status.value.path || '—'}</dd>
                  <dt className="surface-muted">{t('codexCliRuntime.platform')}</dt>
                  <dd className="font-mono">{status.value.platform}</dd>
                  <dt className="surface-muted">{t('codexCliRuntime.status')}</dt>
                  <dd className={cls(ready.value ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}
                    data-testid="codex-cli-runtime-readiness">{t(ready.value ? 'codexCliRuntime.ready' : 'codexCliRuntime.notReady')}</dd>
                </dl> : null}
              {status.value ? <div className="flex flex-wrap items-start justify-between gap-3 border-t border-[var(--surface-edge)] pt-4">
                  <div className="min-w-0">
                    <h4 className="text-sm font-medium">{t('codexCliRuntime.bridgeTitle')}</h4>
                    <p className="mt-1 text-xs surface-muted">{t('codexCliRuntime.bridgeHint')}</p>
                    {!ready.value && !bridgeEnabled.value ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t('codexCliRuntime.bridgeRequiresReady')}</p> : null}
                  </div>
                  <Toggle disabled={busy.value || (!bridgeEnabled.value && !ready.value)}
                    aria-label={t('codexCliRuntime.bridgeTitle')}
                    data-testid="codex-cli-bridge-toggle"
                    modelValue={bridgeEnabled.value}
                    onChange={(v: any) => { bridgeEnabled.value = v }} />
                </div> : null}
              {status.value && !ready.value && !checking.value && !errorKey.value ? <p className="text-xs surface-muted" data-testid="codex-cli-runtime-reason">{reasonLabel.value}</p> : null}
              {errorKey.value ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t(errorKey.value)}</p> : null}
              {installedSuccessfully.value ? <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{t('codexCliRuntime.installedSuccessfully')}</p> : null}
              {bridgeSaved.value ? <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{t('codexCliRuntime.bridgeSaved')}</p> : null}
              <div className="flex flex-wrap gap-2">
                {status.value ? <button className="btn btn-primary btn-sm"
                    type="button"
                    disabled={busy.value || bridgeEnabled.value === status.value.bridge_enabled || (bridgeEnabled.value && !ready.value)}
                    data-testid="codex-cli-bridge-save"
                    onClick={saveBridge}>{t(savingBridge.value ? 'codexCliRuntime.bridgeSaving' : 'codexCliRuntime.bridgeSave')}</button> : null}
                <button className="btn btn-secondary btn-sm"
                  type="button"
                  disabled={busy.value}
                  data-testid="codex-cli-runtime-check"
                  onClick={refresh}>{t('codexCliRuntime.check')}</button>
                <button className="btn btn-primary btn-sm"
                  type="button"
                  disabled={busy.value || !status.value?.can_install || ready.value || errorKey.value === 'codexCliRuntime.checkFailed'}
                  data-testid="codex-cli-runtime-install"
                  onClick={install}>
                  {installing.value ? t('codexCliRuntime.installing') : t(status.value?.installed ? 'codexCliRuntime.updateTarget' : 'codexCliRuntime.installTarget', { version: status.value?.target_version || '—' })}
                </button>
              </div>
              <p className="text-xs surface-muted">{t('codexCliRuntime.versionHint')}</p>
            </section>
    </>
  )
}
