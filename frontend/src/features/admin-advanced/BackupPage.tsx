import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { useAppStore } from '@/stores/app'
import { Button, Input } from '@/components/common/primitives'
import { Dialog } from '@/components/common/overlay'
import { backupAPI, type BackupDownloadResponse, type BackupRecord } from '@/api/admin/backup'
import { errorMessage, reportStepUpError, useStepUp } from './stepUp'
import { BackupConfiguration } from './settings/BackupConfiguration'

const MAX_POLL_COUNT = 900
const statusColors = {
  completed: 'badge-success',
  running: 'badge-primary',
  failed: 'badge-danger',
  pending: 'badge-gray',
}

export default function BackupPage() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const stepUp = useStepUp()
  const [expireDays, setExpireDays] = useState(14)
  const [records, setRecords] = useState<BackupRecord[]>([])
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const [restoringId, setRestoringId] = useState('')
  const [parts, setParts] = useState<BackupDownloadResponse['parts']>()
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null)
  const [password, setPassword] = useState('')
  const [encryptionGuide, setEncryptionGuide] = useState(false)
  const [r2Guide, setR2Guide] = useState(false)
  const mounted = useRef(true)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const restorePollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const stopPoll = useCallback(() => { if (pollRef.current) clearInterval(pollRef.current); pollRef.current = null }, [])
  const stopRestorePoll = useCallback(() => { if (restorePollRef.current) clearInterval(restorePollRef.current); restorePollRef.current = null }, [])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stopPoll(); stopRestorePoll() } }, [stopPoll, stopRestorePoll])

  const listQuery = useQuery({ queryKey: ['admin-backups'], queryFn: backupAPI.listBackups })
  const replaceRecords = useCallback((items: BackupRecord[]) => { if (mounted.current) setRecords(items) }, [])
  useEffect(() => { if (listQuery.data) replaceRecords(listQuery.data.items ?? []) }, [listQuery.data, replaceRecords])
  const loadBackups = useCallback(async () => { const result = await backupAPI.listBackups(); replaceRecords(result.items ?? []) }, [replaceRecords])

  const pollOperation = useCallback((kind: 'backup' | 'restore', id: string) => {
    const stopThis = () => { if (kind === 'backup') stopPoll(); else stopRestorePoll() }
    stopThis()
    let count = 0
    const timer = setInterval(async () => {
      if (!mounted.current || count++ >= MAX_POLL_COUNT) {
        stopThis()
        if (mounted.current) { creatingRef.current = false; setCreating(false); setRestoringId(''); showToast('warning', t(kind === 'backup' ? 'admin.backup.operations.backupRunning' : 'admin.backup.operations.restoreRunning')) }
        return
      }
      try {
        const record = await backupAPI.getBackup(id)
        if (!mounted.current) return
        setRecords(previous => previous.map(item => item.id === id ? record : item))
        const done = kind === 'backup' ? record.status === 'completed' || record.status === 'failed' : record.restore_status === 'completed' || record.restore_status === 'failed'
        if (done) {
          stopThis(); creatingRef.current = false; setCreating(false); setRestoringId('')
          if (kind === 'backup') showToast(record.status === 'completed' ? 'success' : 'error', record.status === 'completed' ? t('admin.backup.operations.backupCreated') : record.error_message || t('admin.backup.operations.backupFailed'))
          else showToast(record.restore_status === 'completed' ? 'success' : 'error', record.restore_status === 'completed' ? t('admin.backup.actions.restoreSuccess') : record.restore_error || t('admin.backup.operations.restoreFailed'))
          void loadBackups()
        }
      } catch { /* transient polling errors do not abort the operation */ }
    }, 2000)
    if (kind === 'backup') pollRef.current = timer; else restorePollRef.current = timer
  }, [showToast, stopPoll, stopRestorePoll, t, loadBackups])

  useEffect(() => {
    if (!listQuery.data) return
    const running = listQuery.data.items?.find(record => record.status === 'running')
    const restoring = listQuery.data.items?.find(record => record.restore_status === 'running')
    if (running) { setCreating(true); pollOperation('backup', running.id) }
    if (restoring) { setRestoringId(restoring.id); pollOperation('restore', restoring.id) }
    return () => { stopPoll(); stopRestorePoll() }
  }, [listQuery.data, pollOperation, stopPoll, stopRestorePoll])

  useEffect(() => {
    const visibility = async () => {
      if (document.hidden) { stopPoll(); stopRestorePoll(); return }
      try {
        const result = await backupAPI.listBackups()
        if (!mounted.current) return
        replaceRecords(result.items ?? [])
        const running = result.items?.find(record => record.status === 'running')
        const restoring = result.items?.find(record => record.restore_status === 'running')
        if (running) { setCreating(true); pollOperation('backup', running.id) }
        if (restoring) { setRestoringId(restoring.id); pollOperation('restore', restoring.id) }
      } catch { /* retain the last known list on refresh failure */ }
    }
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [pollOperation, replaceRecords, stopPoll, stopRestorePoll])

  const create = async () => {
    if (creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    try { const record = await stepUp.run(() => backupAPI.createBackup({ expire_days: expireDays })); if (!mounted.current) return; setRecords(previous => [record, ...previous.filter(item => item.id !== record.id)]); pollOperation('backup', record.id) }
    catch (error) { creatingRef.current = false; setCreating(false); if (!reportStepUpError(error, t, showToast)) showToast(error && typeof error === 'object' && 'status' in error && error.status === 409 ? 'warning' : 'error', errorMessage(error, t('admin.backup.operations.backupFailed'))) }
  }
  const download = async (id: string) => {
    try {
      const result = await stepUp.run(() => backupAPI.getDownloadURL(id))
      if (!mounted.current) return
      if (result.parts?.length) { setParts(result.parts); return }
      if (!result.url) throw new Error(t('admin.backup.actions.downloadFailed'))
      const link = document.createElement('a'); link.href = result.url; link.rel = 'noopener'; link.click()
    } catch (error) { if (!reportStepUpError(error, t, showToast)) showToast('error', errorMessage(error, t('admin.backup.actions.downloadFailed'))) }
  }
  const restore = async () => {
    if (!restoreTarget || !password) return
    const target = restoreTarget
    setRestoringId(target.id); setRestoreTarget(null); setPassword('')
    try { const record = await stepUp.run(() => backupAPI.restoreBackup(target.id, password)); if (!mounted.current) return; setRecords(previous => previous.map(item => item.id === target.id ? record : item)); pollOperation('restore', target.id) }
    catch (error) { setRestoringId(''); if (!reportStepUpError(error, t, showToast)) showToast('error', errorMessage(error, t('admin.backup.operations.restoreFailed'))) }
  }
  const remove = async (id: string) => {
    try { await backupAPI.deleteBackup(id); showToast('success', t('admin.backup.actions.deleted')); await loadBackups() } catch (error) { showToast('error', errorMessage(error, t('errors.networkError'))) }
  }
  const formatSize = (bytes: number) => !bytes || bytes <= 0 ? '-' : bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`
  const formatDate = (value?: string) => {
    if (!value) return '-'
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
  }

  return <div className="space-y-6" data-testid="backup-page">
    <BackupConfiguration openR2={() => setR2Guide(true)} openEncryption={() => setEncryptionGuide(true)} />
    <section className="card workspace-shell">
      <div className="section-head">
        <div className="card-header-stack">
          <h3 className="card-title">{t('admin.backup.operations.title')}</h3>
          <p className="card-desc">{t('admin.backup.operations.description')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">
            <span className="text-xs surface-muted">{t('admin.backup.operations.expireDays')}</span>
            <input type="number" min={0} className="input w-20 text-xs" value={expireDays} onChange={event => setExpireDays(Number(event.target.value))} />
          </label>
          <button type="button" className="btn btn-primary btn-sm" disabled={creating} onClick={() => void create()}>
            {t(creating ? 'admin.backup.operations.backing' : 'admin.backup.operations.createBackup')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={listQuery.isFetching} onClick={() => void listQuery.refetch()}>
            {t(listQuery.isFetching ? 'common.loading' : 'common.refresh')}
          </button>
        </div>
      </div>
      <div className="section-body">
      <div className="record-table-scroll table-container overflow-x-auto">
        <table className="record-table record-table-cards w-full min-w-[800px] text-sm">
          <thead><tr className="border-b border-[var(--surface-edge)] text-left text-xs uppercase tracking-wide surface-muted">
            <th className="px-4 py-2">ID</th>
            {['status', 'fileName', 'size', 'parts', 'expiresAt', 'triggeredBy', 'startedAt', 'actions'].map(key =>
              <th key={key} className="py-2 pr-4">{t(`admin.backup.columns.${key}`)}</th>)}
          </tr></thead>
          <tbody>
            {records.map(record => <tr key={record.id} className="border-b border-[var(--surface-edge)] align-top">
              <td data-label="ID" className="px-4 py-3 font-mono text-xs tabular-nums">{record.id}</td>
              <td data-label={t('admin.backup.columns.status')} className="py-3 pr-4">
                <span className={`badge ${statusColors[record.status]}`}>
                  {record.status === 'running' && record.progress ? t(`admin.backup.progress.${record.progress}`) : t(`admin.backup.status.${record.status}`)}
                </span>
              </td>
              <td data-label={t('admin.backup.columns.fileName')} data-primary className="py-3 pr-4 text-xs">{record.file_name}</td>
              <td data-label={t('admin.backup.columns.size')} className="py-3 pr-4 text-xs tabular-nums">{formatSize(record.size_bytes)}</td>
              <td data-label={t('admin.backup.columns.parts')} className="py-3 pr-4 text-xs tabular-nums">{record.parts?.length || (record.status === 'running' ? '-' : 1)}</td>
              <td data-label={t('admin.backup.columns.expiresAt')} className="py-3 pr-4 text-xs tabular-nums">{record.expires_at ? formatDate(record.expires_at) : t('admin.backup.neverExpire')}</td>
              <td data-label={t('admin.backup.columns.triggeredBy')} className="py-3 pr-4 text-xs">{t(record.triggered_by === 'scheduled' ? 'admin.backup.trigger.scheduled' : 'admin.backup.trigger.manual')}</td>
              <td data-label={t('admin.backup.columns.startedAt')} className="py-3 pr-4 text-xs tabular-nums">{formatDate(record.started_at)}</td>
              <td data-label={t('admin.backup.columns.actions')} data-actions className="py-3 pr-4 text-xs">
                <div className="flex flex-wrap gap-1">
                  {record.status === 'completed' && <>
                    <button type="button" className="btn btn-secondary btn-xs" onClick={() => void download(record.id)}>{t('admin.backup.actions.download')}</button>
                    <button type="button" className="btn btn-secondary btn-xs" disabled={restoringId === record.id} onClick={() => setRestoreTarget(record)}>
                      {t(restoringId === record.id ? 'common.loading' : 'admin.backup.actions.restore')}
                    </button>
                  </>}
                  {record.status !== 'running' && <button type="button" className="btn btn-danger btn-xs"
                    onClick={() => { if (window.confirm(t('admin.backup.actions.deleteConfirm'))) void remove(record.id) }}>{t('common.delete')}</button>}
                </div>
              </td>
            </tr>)}
            {records.length === 0 && <tr><td colSpan={9} className="py-6 text-center text-sm surface-muted">{t('admin.backup.empty')}</td></tr>}
          </tbody>
        </table>
      </div>
      </div>
    </section>
    <Dialog open={r2Guide} onClose={() => setR2Guide(false)} title={t('admin.backup.r2Guide.title')} width="wide"><div className="space-y-5 text-sm"><p className="surface-muted">{t('admin.backup.r2Guide.intro')}</p>{([1, 2, 3, 4] as const).map(step => <section key={step} className="modal-section"><h3 className="font-semibold">{step}. {t(`admin.backup.r2Guide.step${step}.title`)}</h3>{step === 1 && <ol className="ml-5 list-decimal surface-muted">{[1, 2, 3].map(line => <li key={line}>{t(`admin.backup.r2Guide.step1.line${line}`)}</li>)}</ol>}{step === 2 && <><ol className="ml-5 list-decimal surface-muted">{[1, 2, 3, 4].map(line => <li key={line}>{t(`admin.backup.r2Guide.step2.line${line}`)}</li>)}</ol><p className="mt-2 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{t('admin.backup.r2Guide.step2.warning')}</p></>}{step === 3 && <><p className="surface-muted">{t('admin.backup.r2Guide.step3.desc')}</p><code className="mt-1 block rounded surface-inset p-2 text-xs">https://&lt;{t('admin.backup.r2Guide.step3.accountId')}&gt;.r2.cloudflarestorage.com</code></>}{step === 4 && <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]"><table className="record-table w-full text-sm"><tbody>{[{ field: t('admin.backup.s3.endpoint'), value: 'https://<account_id>.r2.cloudflarestorage.com' }, { field: t('admin.backup.s3.region'), value: 'auto' }, { field: t('admin.backup.s3.bucket'), value: t('admin.backup.r2Guide.step4.bucketValue') }, { field: 'Access Key ID', value: t('admin.backup.r2Guide.step4.fromStep2') }, { field: 'Secret Access Key', value: t('admin.backup.r2Guide.step4.fromStep2') }, { field: t('admin.backup.s3.forcePathStyle'), value: t('admin.backup.r2Guide.step4.unchecked') }].map(row => <tr key={row.field} className="border-b border-[var(--surface-edge)] last:border-0"><th className="surface-inset px-3 py-2 text-left font-medium">{row.field}</th><td className="px-3 py-2"><code className="text-xs">{row.value}</code></td></tr>)}</tbody></table></div>}</section>)}<p className="rounded-lg bg-green-500/10 p-3 text-xs text-green-700 dark:text-green-300">{t('admin.backup.r2Guide.freeTier')}</p><div className="text-right"><Button onClick={() => setR2Guide(false)}>{t('common.close')}</Button></div></div></Dialog>
    <Dialog open={encryptionGuide} onClose={() => setEncryptionGuide(false)} title={t('admin.backup.encryptionKeyGuide.title')}><div className="space-y-3 text-sm surface-muted"><p>{t('admin.backup.encryptionKeyGuide.intro')}</p><p>{t('admin.backup.encryptionKeyGuide.whenNeeded')}</p><pre className="overflow-x-auto rounded surface-inset p-3 text-xs">{t('admin.backup.encryptionKeyGuide.generateCommand')}</pre><p>{t('admin.backup.encryptionKeyGuide.pickDeploy')}</p><pre className="overflow-x-auto rounded surface-inset p-3 text-xs">{t('admin.backup.encryptionKeyGuide.binaryYaml')}</pre><p>{t('admin.backup.encryptionKeyGuide.warningsTitle')}</p><ul className="list-disc pl-5"><li>{t('admin.backup.encryptionKeyGuide.warningExisting')}</li><li>{t('admin.backup.encryptionKeyGuide.warningOnce')}</li><li>{t('admin.backup.encryptionKeyGuide.warningNotMinio')}</li><li>{t('admin.backup.encryptionKeyGuide.warningWrongFile')}</li></ul></div></Dialog>
    <Dialog open={!!parts} onClose={() => setParts(undefined)} title={t('admin.backup.actions.downloadParts')}><p className="mb-4 text-sm surface-muted">{t('admin.backup.actions.downloadPartsHint')}</p><div className="space-y-2">{parts?.map(part => <div key={part.index} className="flex items-center justify-between gap-3 surface-subcard p-4"><span>{t('admin.backup.actions.partLabel', { index: part.index })} <span className="text-xs surface-muted">{formatSize(part.size_bytes)}</span></span><a href={part.url} rel="noopener noreferrer" aria-label={part.index === 1 ? t('admin.backup.actions.download') : t('admin.backup.actions.partLabel', { index: part.index })} className="btn btn-secondary btn-sm">{t('admin.backup.actions.download')}</a></div>)}</div></Dialog>
    <Dialog open={!!restoreTarget} onClose={() => { if (!restoringId) { setRestoreTarget(null); setPassword('') } }} title={t('admin.backup.actions.restoreConfirm')} footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRestoreTarget(null)}>{t('common.cancel')}</Button><Button disabled={!password} onClick={() => void restore()}>{t('admin.backup.actions.restore')}</Button></div>}><Input label={t('admin.backup.actions.restorePasswordPrompt')} type="password" value={password} onChange={setPassword} /></Dialog>
    {stepUp.dialog}
  </div>
}
