/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { PreviewFromCRSResult } from '@/api/admin/accounts'
import { Dialog as BaseDialog } from '@/components/common/overlay'

type Step = 'input' | 'preview' | 'result'

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface SyncForm {
  base_url: string
  username: string
  password: string
  sync_proxies: boolean
}

const emptyForm = (): SyncForm => ({ base_url: '', username: '', password: '', sync_proxies: true })

export default function SyncFromCrsModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [currentStep, setCurrentStep] = useState<Step>('input')
  const [previewing, setPreviewing] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [previewResult, setPreviewResult] = useState<PreviewFromCRSResult | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [result, setResult] = useState<Awaited<ReturnType<typeof adminAPI.accounts.syncFromCrs>> | null>(null)
  const [form, setForm] = useState<SyncForm>(emptyForm)

  const hasNewButNoneSelected = !!previewResult && previewResult.new_accounts.length > 0 && selectedIds.size === 0

  const errorItems = (() => {
    if (!result?.items) return []
    return result.items.filter(
      (i) => i.action === 'failed' || (i.action === 'skipped' && i.error !== 'not selected')
    )
  })()

  useEffect(() => {
    if (!props.show) return
    setCurrentStep('input')
    setPreviewResult(null)
    setSelectedIds(new Set())
    setResult(null)
    setForm(emptyForm())
  }, [props.show])

  const handleClose = () => {
    if (syncing || previewing) {
      return
    }
    emit('close')
  }

  const handleBack = () => {
    setCurrentStep('input')
    setPreviewResult(null)
    setSelectedIds(new Set())
  }

  const selectAll = () => {
    if (!previewResult) return
    setSelectedIds(new Set(previewResult.new_accounts.map((a) => a.crs_account_id)))
  }

  const selectNone = () => {
    setSelectedIds(new Set())
  }

  const toggleSelect = (id: string) => {
    setSelectedIds(current => {
      const s = new Set(current)
      if (s.has(id)) {
        s.delete(id)
      } else {
        s.add(id)
      }
      return s
    })
  }

  const handlePreview = async () => {
    if (previewing) return
    if (!form.base_url.trim() || !form.username.trim() || !form.password.trim()) {
      useAppStore.getState().showError(t('admin.accounts.syncMissingFields'))
      return
    }

    setPreviewing(true)
    try {
      const res = await adminAPI.accounts.previewFromCrs({
        base_url: form.base_url.trim(),
        username: form.username.trim(),
        password: form.password
      })
      setPreviewResult(res)
      // Auto-select all new accounts
      setSelectedIds(new Set(res.new_accounts.map((a) => a.crs_account_id)))
      setCurrentStep('preview')
    } catch (error: any) {
      useAppStore.getState().showError(error?.message || t('admin.accounts.crsPreviewFailed'))
    } finally {
      setPreviewing(false)
    }
  }

  const handleSync = async () => {
    if (syncing) return
    if (!form.base_url.trim() || !form.username.trim() || !form.password.trim()) {
      useAppStore.getState().showError(t('admin.accounts.syncMissingFields'))
      return
    }

    setSyncing(true)
    try {
      const res = await adminAPI.accounts.syncFromCrs({
        base_url: form.base_url.trim(),
        username: form.username.trim(),
        password: form.password,
        sync_proxies: form.sync_proxies,
        selected_account_ids: [...selectedIds]
      })
      setResult(res)
      setCurrentStep('result')

      if (res.failed > 0) {
        useAppStore.getState().showError(t('admin.accounts.syncCompletedWithErrors', res as unknown as Record<string, unknown>))
      } else {
        useAppStore.getState().showSuccess(t('admin.accounts.syncCompleted', res as unknown as Record<string, unknown>))
      }
      emit('synced')
    } catch (error: any) {
      useAppStore.getState().showError(error?.message || t('admin.accounts.syncFailed'))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.accounts.syncFromCrsTitle')}
        width="normal"
        closeOnClickOutside
        onClose={handleClose}
        footer={<Fragment><div className="flex justify-end gap-3">
          {currentStep === 'input' ? <Fragment><button className="btn btn-secondary" type="button" disabled={previewing} onClick={handleClose}>{t('common.cancel')}</button><button className="btn btn-primary" type="submit" form="sync-from-crs-form" disabled={previewing}>{previewing ? t('admin.accounts.crsPreviewing') : t('admin.accounts.crsPreview')}</button></Fragment> : currentStep === 'preview' ? <Fragment><button className="btn btn-secondary" type="button" disabled={syncing} onClick={handleBack}>{t('admin.accounts.crsBack')}</button><button className="btn btn-primary" type="button" disabled={syncing || hasNewButNoneSelected} onClick={handleSync}>{syncing ? t('admin.accounts.syncing') : t('admin.accounts.syncNow')}</button></Fragment> : currentStep === 'result' ? <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.close')}</button> : null}
        </div></Fragment>}>
        {currentStep === 'input' ? <form className="space-y-4"
          id="sync-from-crs-form"
          onSubmit={($event: any) => { $event.preventDefault(); handlePreview() }}>
          <div className="text-sm surface-muted">{t('admin.accounts.syncFromCrsDesc')}</div>
          <div className="rounded-lg surface-inset p-3 text-xs surface-muted">{t('admin.accounts.crsUpdateBehaviorNote')}</div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 text-xs text-amber-600 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-400">{t('admin.accounts.crsVersionRequirement')}</div>
          <div className="grid grid-cols-1 gap-4">
            <div>
              <label className="input-label" htmlFor="crs-base-url">{t('admin.accounts.crsBaseUrl')}</label>
              <input className="input"
                id="crs-base-url"
                type="text"
                required
                placeholder={t('admin.accounts.crsBaseUrlPlaceholder')}
                value={form.base_url ?? ''}
                onChange={($event: any) => { const base_url = $event.target.value; setForm(prev => ({ ...prev, base_url })) }} />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="input-label" htmlFor="crs-username">{t('admin.accounts.crsUsername')}</label>
                <input className="input"
                  id="crs-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={form.username ?? ''}
                  onChange={($event: any) => { const username = $event.target.value; setForm(prev => ({ ...prev, username })) }} />
              </div>
              <div>
                <label className="input-label" htmlFor="crs-password">{t('admin.accounts.crsPassword')}</label>
                <input className="input"
                  id="crs-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={form.password ?? ''}
                  onChange={($event: any) => { const password = $event.target.value; setForm(prev => ({ ...prev, password })) }} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm surface-muted">
              <input className="rounded border-[var(--surface-edge)]"
                type="checkbox"
                checked={form.sync_proxies}
                onChange={($event: any) => { const sync_proxies = $event.target.checked; setForm(prev => ({ ...prev, sync_proxies })) }} />
              {" "}
              {t('admin.accounts.syncProxies')}
            </label>
          </div>
        </form> : currentStep === 'preview' && previewResult ? <div className="space-y-4">
          {previewResult.existing_accounts.length ? <div className="rounded-lg surface-inset p-3">
            <div className="mb-2 text-sm font-medium surface-muted">
              {t('admin.accounts.crsExistingAccounts')}
              {" "}
              <span className="ml-1 text-xs surface-muted">({previewResult.existing_accounts.length})</span>
            </div>
            <div className="max-h-32 overflow-auto text-xs surface-muted">
              {previewResult.existing_accounts.map((acc) => (<div className="flex items-center gap-2 py-0.5" key={acc.crs_account_id}>
                <span className="inline-block rounded bg-blue-100/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">{acc.platform}{" / "}{acc.type}</span>
                <span className="truncate">{acc.name}</span>
              </div>))}
            </div>
          </div> : null}
          {previewResult.new_accounts.length ? <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-medium text-gray-900 dark:text-white">
                {t('admin.accounts.crsNewAccounts')}
                {" "}
                <span className="ml-1 text-xs surface-muted">({previewResult.new_accounts.length})</span>
              </div>
              <div className="flex gap-2">
                <button className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 surface-control"
                  type="button"
                  onClick={selectAll}>{t('admin.accounts.crsSelectAll')}</button>
                <button className="text-xs hover:text-gray-600 surface-control surface-muted" type="button" onClick={selectNone}>{t('admin.accounts.crsSelectNone')}</button>
              </div>
            </div>
            <div className="max-h-48 overflow-auto rounded-lg border border-[var(--surface-edge)] p-2">
              {previewResult.new_accounts.map((acc) => (<label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:surface-hover" key={acc.crs_account_id}>
                <input className="rounded border-[var(--surface-edge)]"
                  type="checkbox"
                  checked={selectedIds.has(acc.crs_account_id)}
                  onChange={() => toggleSelect(acc.crs_account_id)} />
                <span className="inline-block rounded bg-green-100/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">{acc.platform}{" / "}{acc.type}</span>
                <span className="truncate text-sm surface-muted">{acc.name}</span>
              </label>))}
            </div>
            <div className="mt-1 text-xs surface-muted">{t('admin.accounts.crsSelectedCount', { count: selectedIds.size })}</div>
          </div> : null}
          <div className="flex items-center gap-2 text-xs surface-muted">
            <span>{t('admin.accounts.syncProxies')}:</span>
            <span className={cls(form.sync_proxies ? 'text-green-600 dark:text-green-400' : 'surface-muted')}>{form.sync_proxies ? t('common.yes') : t('common.no')}</span>
          </div>
          {!previewResult.new_accounts.length ? <div className="rounded-lg surface-inset p-4 text-center text-sm surface-muted">
            {t('admin.accounts.crsNoNewAccounts')}
            {" "}
            {previewResult.existing_accounts.length ? <span>
              {t('admin.accounts.crsWillUpdate', { count: previewResult.existing_accounts.length })}
            </span> : null}
          </div> : null}
        </div> : currentStep === 'result' && result ? <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-4">
            <div className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.syncResult')}</div>
            <div className="text-sm surface-muted">{t('admin.accounts.syncResultSummary', result as unknown as Record<string, unknown>)}</div>
            {errorItems.length ? <div className="mt-2">
              <div className="text-sm font-medium text-red-600 dark:text-red-400">{t('admin.accounts.syncErrors')}</div>
              <div className="mt-2 max-h-48 overflow-auto rounded-lg surface-inset p-3 font-mono text-xs">
                {errorItems.map((item, idx) => (<div className="whitespace-pre-wrap" key={idx}>
                  {item.kind}
                  {" "}
                  {item.crs_account_id}
                  {" — "}
                  {item.action}
                  {item.error ? `: ${item.error}` : ''}
                </div>))}
              </div>
            </div> : null}
          </div>
        </div> : null}
      </BaseDialog>
    </>
  )
}
