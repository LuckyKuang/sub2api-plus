import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { getCodexCLIRuntime, installCodexCLI, updateCodexCLIBridge, type CodexCLIRuntimeStatus } from '@/api/admin/codexCliRuntime'
import { Toggle } from '@/components/common/Toggle'

export default function CodexCLIRuntimeSettings(props: any) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<CodexCLIRuntimeStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [savingBridge, setSavingBridge] = useState(false)
  const [bridgeEnabled, setBridgeEnabled] = useState(false)
  const [bridgeSaved, setBridgeSaved] = useState(false)
  const [errorKey, setErrorKey] = useState('')
  const [installedSuccessfully, setInstalledSuccessfully] = useState(false)
  const generation = useRef(0)

  const busy = checking || installing || savingBridge
  const ready = errorKey !== 'codexCliRuntime.checkFailed' && !!status?.execution_available
    && !!status?.installed && !!status?.version_match && !!status?.source_verified
  const sourceLabel = status?.source === 'managed' ? t('codexCliRuntime.managed')
    : status?.source === 'system' ? t('codexCliRuntime.system')
      : t('codexCliRuntime.noSource')
  const reasonLabel = (() => {
    const code = status?.unavailable_code
    if (code === 'not_installed') return t('codexCliRuntime.notInstalledHint')
    if (code === 'version_mismatch') return t('codexCliRuntime.versionMismatch')
    if (code === 'unsupported_platform') return t('codexCliRuntime.unsupportedPlatform')
    if (code === 'source_unverified') return t('codexCliRuntime.sourceUnverified')
    if (code === 'integrity_check_failed') return t('codexCliRuntime.integrityFailed')
    if (code === 'host_configuration_conflict') return t('codexCliRuntime.hostConfigurationConflict')
    if (code === 'host_configuration_check_failed') return t('codexCliRuntime.hostConfigurationCheckFailed')
    return t('codexCliRuntime.detectionFailed')
  })()

  async function refresh() {
    if (busy) return
    const current = ++generation.current
    setChecking(true)
    setErrorKey('')
    setInstalledSuccessfully(false)
    setBridgeSaved(false)
    try {
      const next = await getCodexCLIRuntime()
      if (current === generation.current) {
        setStatus(next)
        setBridgeEnabled(next.bridge_enabled)
      }
    } catch {
      if (current === generation.current) setErrorKey('codexCliRuntime.checkFailed')
    } finally {
      if (current === generation.current) setChecking(false)
    }
  }

  async function install() {
    if (busy || !status?.can_install || ready || errorKey === 'codexCliRuntime.checkFailed') return
    const current = ++generation.current
    setInstalling(true)
    setErrorKey('')
    setInstalledSuccessfully(false)
    setBridgeSaved(false)
    try {
      const next = await installCodexCLI()
      if (current !== generation.current) return
      setStatus(next)
      setBridgeEnabled(next.bridge_enabled)
      if (next.execution_available && next.installed && next.version_match && next.source_verified) {
        setInstalledSuccessfully(true)
      } else {
        setErrorKey('codexCliRuntime.installFailed')
      }
    } catch {
      if (current === generation.current) setErrorKey('codexCliRuntime.installFailed')
    } finally {
      if (current === generation.current) setInstalling(false)
    }
  }

  async function saveBridge() {
    if (busy || !status || bridgeEnabled === status.bridge_enabled || (bridgeEnabled && !ready)) return
    const current = ++generation.current
    const requested = bridgeEnabled
    setSavingBridge(true)
    setBridgeSaved(false)
    setErrorKey('')
    setInstalledSuccessfully(false)
    try {
      const next = await updateCodexCLIBridge(requested)
      if (current !== generation.current) return
      setStatus(next)
      setBridgeEnabled(next.bridge_enabled)
      setBridgeSaved(true)
    } catch {
      if (current === generation.current) setErrorKey('codexCliRuntime.bridgeSaveFailed')
    } finally {
      if (current === generation.current) setSavingBridge(false)
    }
  }

  useEffect(() => {
    void refresh()
    return () => { generation.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <section className={cls("space-y-4 rounded-lg border border-[var(--surface-edge)] p-4", props.className)}
      data-testid="codex-cli-runtime-settings">
      <div>
        <h3 className="text-sm font-semibold">{t('codexCliRuntime.title')}</h3>
        <p className="mt-1 text-xs surface-muted">{t('codexCliRuntime.description')}</p>
      </div>
      <p className="text-xs surface-muted">{t('codexCliRuntime.taskHint')}</p>
      <p className="text-xs text-amber-700 dark:text-amber-300">{t('codexCliRuntime.permissionsHint')}</p>
      {checking ? <p className="text-sm surface-muted" role="status">{t('codexCliRuntime.checking')}</p> : null}
      {status ? <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="surface-muted">{t('codexCliRuntime.targetVersion')}</dt>
        <dd className="font-mono" data-testid="codex-cli-target-version">{status.target_version}</dd>
        <dt className="surface-muted">{t('codexCliRuntime.installedVersion')}</dt>
        <dd className="font-mono" data-testid="codex-cli-installed-version">
          {status.installed_version || t(status.installed ? 'codexCliRuntime.versionUnavailable' : 'codexCliRuntime.notInstalled')}
        </dd>
        <dt className="surface-muted">{t('codexCliRuntime.source')}</dt>
        <dd data-testid="codex-cli-runtime-source">{sourceLabel}</dd>
        <dt className="surface-muted">{t('codexCliRuntime.verified')}</dt>
        <dd>{status.source_verified ? t('codexCliRuntime.yes') : t('codexCliRuntime.no')}</dd>
        <dt className="surface-muted">{t('codexCliRuntime.path')}</dt>
        <dd className="break-all font-mono text-xs" data-testid="codex-cli-runtime-path">{status.path || '—'}</dd>
        <dt className="surface-muted">{t('codexCliRuntime.platform')}</dt>
        <dd className="font-mono">{status.platform}</dd>
        <dt className="surface-muted">{t('codexCliRuntime.status')}</dt>
        <dd className={cls(ready ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}
          data-testid="codex-cli-runtime-readiness">{t(ready ? 'codexCliRuntime.ready' : 'codexCliRuntime.notReady')}</dd>
      </dl> : null}
      {status ? <div className="flex flex-wrap items-start justify-between gap-3 border-t border-[var(--surface-edge)] pt-4">
        <div className="min-w-0">
          <h4 className="text-sm font-medium">{t('codexCliRuntime.bridgeTitle')}</h4>
          <p className="mt-1 text-xs surface-muted">{t('codexCliRuntime.bridgeHint')}</p>
          {!ready && !bridgeEnabled ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t('codexCliRuntime.bridgeRequiresReady')}</p> : null}
        </div>
        <Toggle disabled={busy || (!bridgeEnabled && !ready)}
          aria-label={t('codexCliRuntime.bridgeTitle')}
          data-testid="codex-cli-bridge-toggle"
          modelValue={bridgeEnabled}
          onChange={(v: any) => { setBridgeEnabled(v) }} />
      </div> : null}
      {status && !ready && !checking && !errorKey ? <p className="text-xs surface-muted" data-testid="codex-cli-runtime-reason">{reasonLabel}</p> : null}
      {errorKey ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{t(errorKey)}</p> : null}
      {installedSuccessfully ? <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{t('codexCliRuntime.installedSuccessfully')}</p> : null}
      {bridgeSaved ? <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{t('codexCliRuntime.bridgeSaved')}</p> : null}
      <div className="flex flex-wrap gap-2">
        {status ? <button className="btn btn-primary btn-sm"
          type="button"
          disabled={busy || bridgeEnabled === status.bridge_enabled || (bridgeEnabled && !ready)}
          data-testid="codex-cli-bridge-save"
          onClick={saveBridge}>{t(savingBridge ? 'codexCliRuntime.bridgeSaving' : 'codexCliRuntime.bridgeSave')}</button> : null}
        <button className="btn btn-secondary btn-sm"
          type="button"
          disabled={busy}
          data-testid="codex-cli-runtime-check"
          onClick={refresh}>{t('codexCliRuntime.check')}</button>
        <button className="btn btn-primary btn-sm"
          type="button"
          disabled={busy || !status?.can_install || ready || errorKey === 'codexCliRuntime.checkFailed'}
          data-testid="codex-cli-runtime-install"
          onClick={install}>
          {installing ? t('codexCliRuntime.installing') : t(status?.installed ? 'codexCliRuntime.updateTarget' : 'codexCliRuntime.installTarget', { version: status?.target_version || '—' })}
        </button>
      </div>
      <p className="text-xs surface-muted">{t('codexCliRuntime.versionHint')}</p>
    </section>
  )
}
