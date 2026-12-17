import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Input } from '@/components/common/primitives'
import { Dialog } from '@/components/common/overlay'
import { useAppStore } from '@/stores/app'
import { systemAPI } from './api'
import { errorMessage } from './stepUp'
import { normalizeDisplayVersion, toDockerImageTag } from '@/utils/version'

export function SystemVersionPanel() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const query = useQuery({ queryKey: ['admin-system-version'], queryFn: () => systemAPI.checkUpdates(false), staleTime: 5 * 60_000 })
  const [rollbackOpen, setRollbackOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [restart, setRestart] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const rollbackVersions = useQuery({ queryKey: ['admin-system-rollback-versions'], queryFn: systemAPI.rollbackVersions, enabled: rollbackOpen })
  const client = useQueryClient()
  const update = useMutation({ mutationFn: () => systemAPI.update(), onSuccess: result => { showToast('success', t('version.updateComplete')); setRestart(result.need_restart); void client.invalidateQueries({ queryKey: ['admin-system-version'] }) }, onError: error => showToast('error', errorMessage(error, t('version.updateFailed'))) })
  const rollback = useMutation({ mutationFn: () => systemAPI.rollback(selected), onSuccess: result => { showToast('success', t('version.rollbackComplete')); setRollbackOpen(false); setRestart(result.need_restart) }, onError: error => showToast('error', errorMessage(error, t('version.rollbackFailed'))) })
  const restartService = async () => {
    setRestarting(true)
    try { await systemAPI.restart() } catch { /* the connection is expected to close while restarting */ }
    finally { setRestarting(false); setRestart(false); window.location.reload() }
  }
  const info = query.data
  return <section data-testid="system-version-panel"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">{t('version.currentVersion')}</h2><p className="mt-1 text-2xl font-bold">v{normalizeDisplayVersion(info?.current_version)}</p><p className="text-sm surface-muted">{info?.has_update ? `${t('version.latestVersion')}: v${normalizeDisplayVersion(info.latest_version)}` : t('version.upToDate')}</p></div><div className="flex gap-2"><Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>{t('version.refresh')}</Button>{info?.has_update && info.build_type === 'release' && <Button loading={update.isPending} onClick={() => update.mutate()}>{t('version.updateNow')}</Button>}{info?.release_info?.html_url && <a className="btn btn-secondary btn-sm" href={info.release_info.html_url} target="_blank" rel="noopener noreferrer">{t('version.viewRelease')}</a>}<Button variant="secondary" onClick={() => setRollbackOpen(true)}>{t('version.rollback')}</Button></div></div>{restart && <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-green-50/[0.15] p-3"><span>{t('version.restartRequired')}</span><Button loading={restarting} onClick={() => void restartService()}>{t('version.restartNow')}</Button></div>}
    <Dialog open={rollbackOpen} onClose={() => setRollbackOpen(false)} title={t('version.rollback')} width="normal">{rollbackVersions.isLoading ? <p>{t('common.loading')}</p> : rollbackVersions.isError ? <p role="alert">{errorMessage(rollbackVersions.error, t('version.loadVersionsFailed'))}</p> : <div className="space-y-3">{rollbackVersions.data?.versions.map(item => <label key={item.version} className="flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] p-3"><input type="radio" name="rollback-version" checked={selected === item.version} onChange={() => setSelected(item.version)} /><span>v{normalizeDisplayVersion(item.version)}</span></label>)}{selected && <><Input label={t('version.manualRollbackCommand')} value={`curl -sSL https://raw.githubusercontent.com/luckykuang/sub2api-plus/v${normalizeDisplayVersion(selected)}/deploy/install.sh | sudo bash -s -- rollback v${normalizeDisplayVersion(selected)}`} readOnly /><Input label="Docker" value={`image: ghcr.io/luckykuang/sub2api-plus:${toDockerImageTag(selected)}`} readOnly /></>}<p className="text-xs text-amber-600">{t('version.rollbackWarning')}</p><div className="flex justify-end"><Button variant="danger" disabled={!selected} loading={rollback.isPending} onClick={() => rollback.mutate()}>{t('version.rollbackConfirm', { version: `v${normalizeDisplayVersion(selected)}` })}</Button></div></div>}</Dialog>
  </section>
}

export default function SystemVersionPage() { return <div className="workspace-page"><section className="card workspace-shell p-5"><SystemVersionPanel /></section></div> }
