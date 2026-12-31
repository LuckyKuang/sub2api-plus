import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { Switch } from '@/components/common/primitives'
import { useAppStore } from '@/stores/app'
import { backupAPI, type BackupS3Config, type BackupScheduleConfig } from '@/api/admin/backup'
import { errorMessage, reportStepUpError, useStepUp } from '../stepUp'

const labelStyle = 'mb-1 block text-xs font-medium surface-muted'
const helpStyle = 'text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control'
const checkStyle = 'inline-flex items-center gap-2 text-sm md:col-span-2 surface-muted'
const headingStyle = 'text-base font-semibold text-gray-900 dark:text-white'

export function backupPrefixPreview(prefix: string, appendDatePath: boolean): string {
  const base = prefix.trim().replace(/\/+$/, '') || 'backups'
  return `${base}/${appendDatePath ? 'yyyy/MM/dd/' : ''}`
}

// Only editable fields may be sent back. Saved credentials are never
// populated into the password field or copied into the test request.
function storageFields(config: BackupS3Config): BackupS3Config {
  return {
    endpoint: config.endpoint || '', region: config.region || 'auto', bucket: config.bucket || '',
    access_key_id: config.access_key_id || '', secret_access_key: '', prefix: config.prefix || 'backups/',
    append_date_path: config.append_date_path ?? true, force_path_style: !!config.force_path_style,
  }
}
function scheduleFields(config: BackupScheduleConfig): BackupScheduleConfig {
  return {
    enabled: !!config.enabled, cron_expr: config.cron_expr || '0 2 * * *',
    retain_days: config.retain_days || 14, retain_count: config.retain_count || 10,
  }
}

export function BackupConfiguration({ openR2, openEncryption }: { openR2: () => void; openEncryption: () => void }) {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const stepUp = useStepUp()
  const [storageDraft, setStorage] = useState<BackupS3Config>()
  const [scheduleDraft, setSchedule] = useState<BackupScheduleConfig>()
  const storageQuery = useQuery({ queryKey: ['admin-backup-s3'], queryFn: async () => storageFields(await backupAPI.getS3Config()) })
  const scheduleQuery = useQuery({ queryKey: ['admin-backup-schedule'], queryFn: async () => scheduleFields(await backupAPI.getSchedule()) })
  const s3 = storageDraft ?? storageQuery.data
  const schedule = scheduleDraft ?? scheduleQuery.data ?? (scheduleQuery.isError ? scheduleFields({} as BackupScheduleConfig) : undefined)

  const report = (error: unknown) => showToast('error', errorMessage(error, t('errors.networkError')))
  useEffect(() => {
    if (scheduleQuery.isError) showToast('error', errorMessage(scheduleQuery.error, t('errors.networkError')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleQuery.isError])
  const test = useMutation({
    mutationFn: (draft: BackupS3Config) => backupAPI.testS3Connection(draft),
    onSuccess: ({ ok, message }) => showToast(ok ? 'success' : 'error', message || t(ok ? 'admin.backup.s3.testSuccess' : 'admin.backup.s3.testFailed')),
    onError: report,
  })
  const store = useMutation({
    mutationFn: (draft: BackupS3Config) => stepUp.run(() => backupAPI.updateS3Config(draft)),
    onSuccess: async (_, submitted) => {
      showToast('success', t('admin.backup.s3.saved'))
      const saved = { ...submitted, secret_access_key: '' }
      setStorage(current => current === submitted ? saved : current)
      const result = await storageQuery.refetch()
      if (result.error) report(result.error)
      else setStorage(current => current === saved ? undefined : current)
    },
    onError: error => {
      if (reportStepUpError(error, t, showToast)) return
      report(error)
      const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
      if (code === 'SECRET_ENCRYPTION_KEY_NOT_CONFIGURED' || errorMessage(error, '').includes('TOTP_ENCRYPTION_KEY')) openEncryption()
    },
  })
  const saveSchedule = useMutation({
    mutationFn: (value: BackupScheduleConfig) => backupAPI.updateSchedule(value),
    onSuccess: () => showToast('success', t('admin.backup.schedule.saved')),
    onError: report,
  })
  const retry = (load: () => void) => <div role="alert" className="card workspace-shell state-card">
    {t('errors.networkError')} <button type="button" className="btn btn-secondary btn-sm" onClick={load}>{t('common.retry')}</button>
  </div>
  return <>
    {s3 ? <section className="card workspace-shell">
      <div className="section-head"><div className="card-header-stack">
        <h3 className={headingStyle}>{t('admin.backup.s3.title')}</h3>
        <p className="mt-1 text-sm surface-muted">{t('admin.backup.s3.descriptionPrefix')}{' '}
          <button type="button" className={helpStyle} onClick={openR2}>Cloudflare R2</button>{' '}
          {t('admin.backup.s3.descriptionSuffix')}</p>
      </div></div>
      <div className="section-body space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(['endpoint', 'region', 'bucket'] as const).map(field => <div key={field}>
          <label htmlFor={`backup-${field}`} className={labelStyle}>{t(`admin.backup.s3.${field}`)}</label>
          <input className="input w-full" id={`backup-${field}`} value={s3[field]}
            placeholder={field === 'region' ? 'auto' : field === 'endpoint' ? 'https://<account_id>.r2.cloudflarestorage.com' : undefined}
            onChange={event => setStorage({ ...s3, [field]: event.target.value })} />
        </div>)}
        <div>
          <div className="mb-1 flex min-h-6 items-center justify-between gap-3">
            <label htmlFor="backup-prefix" className="block text-xs font-medium surface-muted">{t('admin.backup.s3.prefix')}</label>
            <div className="flex items-center gap-2">
              <span className="text-xs surface-muted">{t('admin.backup.s3.appendDatePath')}</span>
              <Switch checked={s3.append_date_path} onChange={append_date_path => setStorage({ ...s3, append_date_path })}
                data-testid="backup-s3-date-path-toggle" label={t('admin.backup.s3.appendDatePath')} />
            </div>
          </div>
          <input id="backup-prefix" className="input w-full" value={s3.prefix} placeholder="backups/"
            onChange={event => setStorage({ ...s3, prefix: event.target.value })} />
          <p className="mt-1 text-xs surface-muted">{t('admin.backup.s3.prefixPreview', { prefix: backupPrefixPreview(s3.prefix, s3.append_date_path) })}</p>
        </div>
        <div>
          <label htmlFor="backup-access" className={labelStyle}>{t('admin.backup.s3.accessKeyId')}</label>
          <input id="backup-access" className="input w-full" value={s3.access_key_id}
            onChange={event => setStorage({ ...s3, access_key_id: event.target.value })} />
        </div>
        <div>
          <div className="mb-1 flex items-center text-xs font-medium surface-muted">
            <label htmlFor="backup-secret">{t('admin.backup.s3.secretAccessKey')}</label>
            <HelpTooltip widthClass="w-80"><p>{t('admin.backup.s3.secretHelp')}</p></HelpTooltip>
            <button type="button" className={`ml-2 ${helpStyle}`} onClick={openEncryption}>{t('admin.backup.s3.secretGuideLink')}</button>
          </div>
          <input type="password" id="backup-secret" autoComplete="new-password" className="input w-full" value={s3.secret_access_key}
            placeholder={storageQuery.data?.access_key_id ? t('admin.backup.s3.secretConfigured') : ''}
            onChange={event => setStorage({ ...s3, secret_access_key: event.target.value })} />
        </div>
        <label className={checkStyle}>
          <input type="checkbox" checked={s3.force_path_style} onChange={event => setStorage({ ...s3, force_path_style: event.target.checked })} />
          <span>{t('admin.backup.s3.forcePathStyle')}</span>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary btn-sm" disabled={test.isPending} onClick={() => test.mutate(s3)}>
          {t(test.isPending ? 'common.loading' : 'admin.backup.s3.testConnection')}
        </button>
        <button type="button" className="btn btn-primary btn-sm" data-testid="save-backup-s3" disabled={store.isPending} onClick={() => store.mutate(s3)}>
          {t(store.isPending ? 'common.loading' : 'common.save')}
        </button>
      </div>
      </div>
    </section> : storageQuery.isError && retry(() => void storageQuery.refetch())}
    {schedule ? <section className="card workspace-shell">
      <div className="section-head"><div className="card-header-stack">
        <h3 className={headingStyle}>{t('admin.backup.schedule.title')}</h3>
        <p className="mt-1 text-sm surface-muted">{t('admin.backup.schedule.description')}</p>
      </div></div>
      <div className="section-body space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className={checkStyle}>
          <input type="checkbox" checked={schedule.enabled} onChange={event => setSchedule({ ...schedule, enabled: event.target.checked })} />
          <span>{t('admin.backup.schedule.enabled')}</span>
        </label>
        <div>
          <label htmlFor="backup-cron" className={labelStyle}>{t('admin.backup.schedule.cronExpr')}</label>
          <input id="backup-cron" className="input w-full" value={schedule.cron_expr} placeholder="0 2 * * *"
            onChange={event => setSchedule({ ...schedule, cron_expr: event.target.value })} />
          <p className="mt-1 text-xs surface-muted">{t('admin.backup.schedule.cronHint')}</p>
        </div>
        {([['retain_days', 'retainDays'], ['retain_count', 'retainCount']] as const).map(([name, label]) => <div key={name}>
          <label htmlFor={`backup-${name}`} className={labelStyle}>{t(`admin.backup.schedule.${label}`)}</label>
          <input id={`backup-${name}`} className="input w-full" type="number" min={0} value={schedule[name]}
            onChange={event => setSchedule({ ...schedule, [name]: Number(event.target.value) })} />
          <p className="mt-1 text-xs surface-muted">{t(`admin.backup.schedule.${label}Hint`)}</p>
        </div>)}
      </div>
      <div>
        <button type="button" className="btn btn-primary btn-sm" data-testid="save-backup-schedule" disabled={saveSchedule.isPending}
          onClick={() => saveSchedule.mutate(schedule)}>{t(saveSchedule.isPending ? 'common.loading' : 'common.save')}</button>
      </div>
      </div>
    </section> : scheduleQuery.isError && retry(() => void scheduleQuery.refetch())}
    {stepUp.dialog}
  </>
}
