import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getCodexCLIRuntime, installCodexCLI, updateCodexCLIBridge } from '@/api/admin/codexCliRuntime'
import { Button, Checkbox, Textarea } from '@/components/common/primitives'
import { reportStepUpError, useStepUp } from '../stepUp'
import { useAppStore } from '@/stores/app'

export function CodexRuntimeSettings() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const stepUp = useStepUp()
  const client = useQueryClient()
  const [error, setError] = useState('')
  const query = useQuery({ queryKey: ['admin-codex-runtime'], queryFn: getCodexCLIRuntime })
  useEffect(() => { if (query.isError) setError('codexCliRuntime.checkFailed') }, [query.isError])
  const status = query.data
  const ready = !!status && !error && status.execution_available && status.installed && status.version_match && status.source_verified
  const install = useMutation({
    mutationFn: () => stepUp.run(installCodexCLI),
    onSuccess: value => {
      client.setQueryData(['admin-codex-runtime'], value)
      setError(value.execution_available && value.installed && value.version_match && value.source_verified ? '' : 'codexCliRuntime.installFailed')
    },
    onError: cause => { if (!reportStepUpError(cause, t, showToast)) setError('codexCliRuntime.installFailed') },
  })
  const bridge = useMutation({
    mutationFn: (enabled: boolean) => stepUp.run(() => updateCodexCLIBridge(enabled)),
    onSuccess: value => { client.setQueryData(['admin-codex-runtime'], value); setError('') },
    onError: cause => { if (!reportStepUpError(cause, t, showToast)) setError('codexCliRuntime.bridgeSaveFailed') },
  })
  return <section className="card workspace-shell" data-testid="codex-runtime-settings"><div className="section-head"><div className="card-header-stack"><h2 className="text-lg font-semibold">{t('codexCliRuntime.title')}</h2><p className="text-sm surface-muted">{t('codexCliRuntime.description')}</p></div><Button variant="secondary" loading={query.isFetching} onClick={() => { setError(''); void query.refetch() }}>{t('common.refresh')}</Button></div><div className="section-body space-y-4">{error && <p role="alert" className="text-sm text-red-600">{t(error)}</p>}{status ? <><dl className="grid gap-3 sm:grid-cols-2"><div><dt className="text-xs surface-muted">{t('codexCliRuntime.targetVersion')}</dt><dd>{status.target_version}</dd></div><div><dt className="text-xs surface-muted">{t('codexCliRuntime.installedVersion')}</dt><dd>{status.installed_version || '—'}</dd></div><div><dt className="text-xs surface-muted">{t('codexCliRuntime.source')}</dt><dd>{t(`codexCliRuntime.${status.source}`)}</dd></div><div><dt className="text-xs surface-muted">{t('codexCliRuntime.path')}</dt><dd className="break-all font-mono text-xs">{status.path}</dd></div></dl>{status.message && <p className="text-sm surface-muted">{status.message}</p>}<div className="flex flex-wrap items-center gap-3"><Button disabled={!status.can_install || ready || !!error} loading={install.isPending} onClick={() => install.mutate()}>{t(status.installed ? 'codexCliRuntime.updateTarget' : 'codexCliRuntime.installTarget', { version: status.target_version })}</Button><Checkbox label={t('codexCliRuntime.bridge')} checked={status.bridge_enabled} disabled={!ready || bridge.isPending} onChange={enabled => bridge.mutate(enabled)} /></div>{status.default_config_toml && <Textarea label={t('codexCliRuntime.defaultConfig')} value={status.default_config_toml} readOnly rows={8} />}</> : query.isError ? <Button variant="secondary" onClick={() => void query.refetch()}>{t('common.retry')}</Button> : <p>{t('common.loading')}</p>}{stepUp.dialog}</div></section>
}
