import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { useStepUp, isStepUpBlocked, isStepUpCancelled, stepUpBlockReason } from '@/lib/stepUp'
import { extractApiErrorCode, extractApiErrorMessage } from '@/utils/apiError'
import { useImageTaskModes } from '@/lib/imageTaskModes'
import { getImageTaskSettings, testImageTaskStorage, updateImageTaskSettings, type ImageStorageSettingsPayload } from '@/api/imageTasks'
import { Toggle } from '@/components/common/Toggle'
import TotpStepUpDialog from '@/components/auth/TotpStepUpDialog'

interface StorageForm {
  reuse_backup_s3: boolean
  bucket: string
  prefix: string
  append_date_path: boolean
  public_base_url: string
  presign_expiry_hours: number
  endpoint: string
  region: string
  access_key_id: string
  secret_access_key: string
  force_path_style: boolean
}

export default function ImageTaskSettings(props: any) {
  const { t } = useTranslation()
  const stepUp = useStepUp()
  const { refreshImageTaskModes } = useImageTaskModes()

  const [ordinaryEnabled, setOrdinaryEnabled] = useState(false)
  const [batchEnabled, setBatchEnabled] = useState(false)
  const [secretConfigured, setSecretConfigured] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [switchSaving, setSwitchSaving] = useState({ ordinary: false, batch: false })
  const [storage, setStorage] = useState<StorageForm>({
    reuse_backup_s3: false,
    bucket: '',
    prefix: 'images/',
    append_date_path: false,
    public_base_url: '',
    presign_expiry_hours: 24,
    endpoint: '',
    region: 'auto',
    access_key_id: '',
    secret_access_key: '',
    force_path_style: false,
  })

  const prefixPreview = (() => {
    const base = (storage.prefix || '').trim().replace(/\/+$/, '') || 'images'
    return base + '/' + (storage.append_date_path ? 'yyyy/MM/dd/' : '')
  })()

  function patchStorage(patch: Partial<StorageForm>) {
    setStorage(current => ({ ...current, ...patch }))
  }

  function applySettings(next: { ordinary_enabled: boolean; batch_enabled: boolean; storage: ImageStorageSettingsPayload; storage_secret_configured: boolean }) {
    setOrdinaryEnabled(next.ordinary_enabled)
    setBatchEnabled(next.batch_enabled)
    setSecretConfigured(next.storage_secret_configured)
    setStorage({
      reuse_backup_s3: next.storage.reuse_backup_s3 ?? false,
      bucket: next.storage.bucket ?? '',
      prefix: next.storage.prefix || 'images/',
      append_date_path: next.storage.append_date_path ?? false,
      public_base_url: next.storage.public_base_url ?? '',
      presign_expiry_hours: next.storage.presign_expiry_hours ?? 24,
      endpoint: next.storage.endpoint ?? '',
      region: next.storage.region || 'auto',
      access_key_id: next.storage.access_key_id ?? '',
      secret_access_key: '',
      force_path_style: next.storage.force_path_style ?? false,
    })
  }

  async function load() {
    try {
      applySettings(await getImageTaskSettings())
    } catch (error) {
      useAppStore.getState().showError(extractApiErrorMessage(error, t('errors.networkError')))
    }
  }

  function reportError(error: unknown) {
    if (isStepUpBlocked(error)) {
      useAppStore.getState().showError(
        stepUpBlockReason(error) === 'STEP_UP_ADMIN_API_KEY_FORBIDDEN'
          ? t('stepUp.adminApiKeyForbidden')
          : t('stepUp.notEnabled')
      )
      return
    }
    useAppStore.getState().showError(extractApiErrorMessage(error, t('errors.networkError')))
  }

  // Each switch persists independently so a rejection cannot roll back the other switch.
  async function persistSwitch(mode: 'ordinary' | 'batch', value: boolean) {
    if (saving || switchSaving[mode]) return
    const previous = mode === 'ordinary' ? ordinaryEnabled : batchEnabled
    const setTarget = mode === 'ordinary' ? setOrdinaryEnabled : setBatchEnabled
    setTarget(value)
    setSwitchSaving(current => ({ ...current, [mode]: true }))
    try {
      const next = await stepUp.run(() => updateImageTaskSettings(
        mode === 'ordinary' ? { ordinary_enabled: value } : { batch_enabled: value },
      ))
      // Only this switch's value is acknowledged; the other response is a stale snapshot.
      setTarget(mode === 'ordinary' ? next.ordinary_enabled : next.batch_enabled)
      void refreshImageTaskModes(true)
      useAppStore.getState().showSuccess(t('admin.imageTasks.saved'))
    } catch (error) {
      setTarget(previous)
      if (isStepUpCancelled(error)) return
      if (extractApiErrorCode(error) === 'IMAGE_STORAGE_INCOMPLETE') {
        useAppStore.getState().showError(t('admin.imageTasks.switches.storageRequired'))
        return
      }
      reportError(error)
    } finally {
      setSwitchSaving(current => ({ ...current, [mode]: false }))
    }
  }

  async function save() {
    if (saving || switchSaving.ordinary || switchSaving.batch) return
    setSaving(true)
    try {
      const next = await stepUp.run(() => updateImageTaskSettings({
        ordinary_enabled: ordinaryEnabled,
        batch_enabled: batchEnabled,
        storage: { ...storage },
      }))
      applySettings(next)
      void refreshImageTaskModes(true)
      useAppStore.getState().showSuccess(t('admin.imageTasks.saved'))
    } catch (error) {
      if (isStepUpCancelled(error)) return
      if (extractApiErrorCode(error) === 'IMAGE_STORAGE_INCOMPLETE') {
        useAppStore.getState().showError(t('admin.imageTasks.switches.storageRequired'))
        return
      }
      reportError(error)
    } finally {
      setSaving(false)
    }
  }

  async function testConnection() {
    setTesting(true)
    try {
      const result = await testImageTaskStorage({ ...storage })
      if (result.ok) {
        useAppStore.getState().showSuccess(result.message || t('admin.imageTasks.storage.testSuccess'))
      } else {
        useAppStore.getState().showError(result.message || t('admin.imageTasks.storage.testFailed'))
      }
    } catch (error) {
      reportError(error)
    } finally {
      setTesting(false)
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [])

  return (
    <div className={cls("space-y-6", props.className)}>
      <div className="card workspace-shell p-6">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.imageTasks.switches.title')}</h3>
          <p className="mt-1 text-sm surface-muted">{t('admin.imageTasks.switches.description')}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="flex items-start justify-between gap-4 rounded border border-[var(--surface-edge)] p-4 surface-inset">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.imageTasks.switches.ordinary')}</span>
              <span className="mt-1 block text-xs surface-muted">{t('admin.imageTasks.switches.ordinaryHint')}</span>
            </span>
            <Toggle modelValue={ordinaryEnabled}
              disabled={saving || switchSaving.ordinary}
              data-testid="image-task-ordinary-toggle"
              aria-label={t('admin.imageTasks.switches.ordinary')}
              onChange={value => persistSwitch('ordinary', value)} />
          </label>
          <label className="flex items-start justify-between gap-4 rounded border border-[var(--surface-edge)] p-4 surface-inset">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.imageTasks.switches.batch')}</span>
              <span className="mt-1 block text-xs surface-muted">{t('admin.imageTasks.switches.batchHint')}</span>
            </span>
            <Toggle modelValue={batchEnabled}
              disabled={saving || switchSaving.batch}
              data-testid="image-task-batch-toggle"
              aria-label={t('admin.imageTasks.switches.batch')}
              onChange={value => persistSwitch('batch', value)} />
          </label>
        </div>
        <p className="mt-3 text-xs surface-muted">{t('admin.imageTasks.switches.historyHint')}</p>
      </div>
      <div className="card workspace-shell p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.imageTasks.storage.title')}</h3>
            <p className="mt-1 text-sm surface-muted">{t('admin.imageTasks.storage.description')}</p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-sm surface-muted">
          <input type="checkbox"
            checked={Boolean(storage.reuse_backup_s3)}
            onChange={($event: any) => { patchStorage({ reuse_backup_s3: $event.target.checked }) }} />
          <span>{t('admin.imageTasks.storage.reuseBackupS3')}</span>
        </label>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.bucket')}</label>
            <input className="input w-full"
              placeholder={storage.reuse_backup_s3 ? t('admin.imageTasks.storage.bucketInherited') : ''}
              value={storage.bucket ?? ''}
              onChange={($event: any) => { patchStorage({ bucket: $event.target.value }) }} />
          </div>
          <div>
            <div className="mb-1 flex min-h-6 items-center justify-between gap-3">
              <label className="block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.prefix')}</label>
              <div className="flex items-center gap-2">
                <span className="text-xs surface-muted">{t('admin.imageTasks.storage.appendDatePath')}</span>
                <Toggle data-testid="image-task-storage-date-path"
                  aria-label={t('admin.imageTasks.storage.appendDatePath')}
                  modelValue={storage.append_date_path}
                  onChange={(v: any) => { patchStorage({ append_date_path: v }) }} />
              </div>
            </div>
            <input className="input w-full"
              placeholder="images/"
              value={storage.prefix ?? ''}
              onChange={($event: any) => { patchStorage({ prefix: $event.target.value }) }} />
            <p className="mt-1 text-xs surface-muted">{prefixPreview}</p>
          </div>
          {!storage.reuse_backup_s3 ? <Fragment><div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.endpoint')}</label>
            <input className="input w-full"
              placeholder={"https://<account_id>.r2.cloudflarestorage.com"}
              value={storage.endpoint ?? ''}
              onChange={($event: any) => { patchStorage({ endpoint: $event.target.value }) }} />
          </div><div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.region')}</label>
            <input className="input w-full"
              placeholder="auto"
              value={storage.region ?? ''}
              onChange={($event: any) => { patchStorage({ region: $event.target.value }) }} />
          </div><div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.accessKeyId')}</label>
            <input className="input w-full"
              value={storage.access_key_id ?? ''}
              onChange={($event: any) => { patchStorage({ access_key_id: $event.target.value }) }} />
          </div><div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.secretAccessKey')}</label>
            <input className="input w-full"
              type="password"
              placeholder={secretConfigured ? t('admin.imageTasks.storage.secretConfigured') : ''}
              value={storage.secret_access_key ?? ''}
              onChange={($event: any) => { patchStorage({ secret_access_key: $event.target.value }) }} />
          </div><label className="inline-flex items-center gap-2 text-sm md:col-span-2 surface-muted">
            <input type="checkbox"
              checked={Boolean(storage.force_path_style)}
              onChange={($event: any) => { patchStorage({ force_path_style: $event.target.checked }) }} />
            <span>{t('admin.imageTasks.storage.forcePathStyle')}</span>
          </label></Fragment> : null}
          <div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.publicBaseUrl')}</label>
            <input className="input w-full"
              placeholder={t('admin.imageTasks.storage.publicBaseUrlPlaceholder')}
              value={storage.public_base_url ?? ''}
              onChange={($event: any) => { patchStorage({ public_base_url: $event.target.value }) }} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium surface-muted">{t('admin.imageTasks.storage.presignExpiryHours')}</label>
            <input className="input w-full"
              type="number"
              min="1"
              value={storage.presign_expiry_hours ?? ''}
              onChange={($event: any) => { patchStorage({ presign_expiry_hours: Number($event.target.value) }) }} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-secondary btn-sm" type="button" disabled={testing} onClick={testConnection}>{testing ? t('common.loading') : t('admin.imageTasks.storage.testConnection')}</button>
          <button className="btn btn-primary btn-sm"
            type="button"
            data-testid="save-image-task-settings"
            disabled={saving || switchSaving.ordinary || switchSaving.batch}
            onClick={save}>{saving ? t('common.loading') : t('common.save')}</button>
        </div>
      </div>
      <TotpStepUpDialog controller={stepUp} />
    </div>
  )
}
