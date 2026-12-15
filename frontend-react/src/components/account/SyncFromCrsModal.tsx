/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/SyncFromCrsModal.vue
import { useSetup, ref, reactive, computed, watch, useI18n, cls, vFor, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { PreviewFromCRSResult } from '@/api/admin/accounts'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Emits {
  (e: 'close'): void
  (e: 'synced'): void
}

type Step = 'input' | 'preview' | 'result'

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function SyncFromCrsModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      show: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const currentStep = ref<Step>('input')
    const previewing = ref(false)
    const syncing = ref(false)
    const previewResult = ref<PreviewFromCRSResult | null>(null)
    const selectedIds = ref(new Set<string>())
    const result = ref<Awaited<ReturnType<typeof adminAPI.accounts.syncFromCrs>> | null>(null)

    const form = reactive({
      base_url: '',
      username: '',
      password: '',
      sync_proxies: true
    })

    const hasNewButNoneSelected = computed(() => {
      if (!previewResult.value) return false
      return previewResult.value.new_accounts.length > 0 && selectedIds.value.size === 0
    })

    const errorItems = computed(() => {
      if (!result.value?.items) return []
      return result.value.items.filter(
        (i) => i.action === 'failed' || (i.action === 'skipped' && i.error !== 'not selected')
      )
    })

    watch(
      () => props.show,
      (open) => {
        if (open) {
          currentStep.value = 'input'
          previewResult.value = null
          selectedIds.value = new Set()
          result.value = null
          form.base_url = ''
          form.username = ''
          form.password = ''
          form.sync_proxies = true
        }
      }
    )

    const handleClose = () => {
      if (syncing.value || previewing.value) {
        return
      }
      emit('close')
    }

    const handleBack = () => {
      currentStep.value = 'input'
      previewResult.value = null
      selectedIds.value = new Set()
    }

    const selectAll = () => {
      if (!previewResult.value) return
      selectedIds.value = new Set(previewResult.value.new_accounts.map((a) => a.crs_account_id))
    }

    const selectNone = () => {
      selectedIds.value = new Set()
    }

    const toggleSelect = (id: string) => {
      const s = new Set(selectedIds.value)
      if (s.has(id)) {
        s.delete(id)
      } else {
        s.add(id)
      }
      selectedIds.value = s
    }

    const handlePreview = async () => {
      if (!form.base_url.trim() || !form.username.trim() || !form.password.trim()) {
        appStore.showError(t('admin.accounts.syncMissingFields'))
        return
      }

      previewing.value = true
      try {
        const res = await adminAPI.accounts.previewFromCrs({
          base_url: form.base_url.trim(),
          username: form.username.trim(),
          password: form.password
        })
        previewResult.value = res
        // Auto-select all new accounts
        selectedIds.value = new Set(res.new_accounts.map((a) => a.crs_account_id))
        currentStep.value = 'preview'
      } catch (error: any) {
        appStore.showError(error?.message || t('admin.accounts.crsPreviewFailed'))
      } finally {
        previewing.value = false
      }
    }

    const handleSync = async () => {
      if (!form.base_url.trim() || !form.username.trim() || !form.password.trim()) {
        appStore.showError(t('admin.accounts.syncMissingFields'))
        return
      }

      syncing.value = true
      try {
        const res = await adminAPI.accounts.syncFromCrs({
          base_url: form.base_url.trim(),
          username: form.username.trim(),
          password: form.password,
          sync_proxies: form.sync_proxies,
          selected_account_ids: [...selectedIds.value]
        })
        result.value = res
        currentStep.value = 'result'

        if (res.failed > 0) {
          appStore.showError(t('admin.accounts.syncCompletedWithErrors', res))
        } else {
          appStore.showSuccess(t('admin.accounts.syncCompleted', res))
        }
        emit('synced')
      } catch (error: any) {
        appStore.showError(error?.message || t('admin.accounts.syncFailed'))
      } finally {
        syncing.value = false
      }
    }

    return { t, handleClose, handleBack, handleSync, handlePreview, form, selectAll, selectNone, toggleSelect, previewing, currentStep, syncing, hasNewButNoneSelected, previewResult, selectedIds, result, errorItems }
  }, props)
  const { t, handleClose, handleBack, handleSync, handlePreview, form, selectAll, selectNone, toggleSelect, previewing, currentStep, syncing, hasNewButNoneSelected, previewResult, selectedIds, result, errorItems } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.syncFromCrsTitle')}
              width="normal"
              closeOnClickOutside
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  {currentStep.value === 'input' ? <Fragment><button className="btn btn-secondary" type="button" disabled={previewing.value} onClick={handleClose}>{t('common.cancel')}</button><button className="btn btn-primary" type="submit" form="sync-from-crs-form" disabled={previewing.value}>{previewing.value ? t('admin.accounts.crsPreviewing') : t('admin.accounts.crsPreview')}</button></Fragment> : currentStep.value === 'preview' ? <Fragment><button className="btn btn-secondary" type="button" disabled={syncing.value} onClick={handleBack}>{t('admin.accounts.crsBack')}</button><button className="btn btn-primary" type="button" disabled={syncing.value || hasNewButNoneSelected.value} onClick={handleSync}>{syncing.value ? t('admin.accounts.syncing') : t('admin.accounts.syncNow')}</button></Fragment> : currentStep.value === 'result' ? <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.close')}</button> : null}
                </div></Fragment>}>
              {currentStep.value === 'input' ? <form className="space-y-4"
                  id="sync-from-crs-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handlePreview($event) }}>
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
                        onChange={($event: any) => { form.base_url = $event.target.value }} />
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
                          onChange={($event: any) => { form.username = $event.target.value }} />
                      </div>
                      <div>
                        <label className="input-label" htmlFor="crs-password">{t('admin.accounts.crsPassword')}</label>
                        <input className="input"
                          id="crs-password"
                          type="password"
                          required
                          autoComplete="current-password"
                          value={form.password ?? ''}
                          onChange={($event: any) => { form.password = $event.target.value }} />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-sm surface-muted">
                      <input className="rounded border-[var(--surface-edge)]"
                        type="checkbox"
                        checked={chkChecked(form.sync_proxies, undefined, undefined)}
                        onChange={($event: any) => { form.sync_proxies = chkNext(form.sync_proxies, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('admin.accounts.syncProxies')}
                    </label>
                  </div>
                </form> : currentStep.value === 'preview' && previewResult.value ? <div className="space-y-4">
                  {previewResult.value.existing_accounts.length ? <div className="rounded-lg surface-inset p-3">
                      <div className="mb-2 text-sm font-medium surface-muted">
                        {t('admin.accounts.crsExistingAccounts')}
                        {" "}
                        <span className="ml-1 text-xs surface-muted">({previewResult.value.existing_accounts.length})</span>
                      </div>
                      <div className="max-h-32 overflow-auto text-xs surface-muted">
                        {vFor(previewResult.value.existing_accounts, (acc) => (<div className="flex items-center gap-2 py-0.5" key={acc.crs_account_id}>
                            <span className="inline-block rounded bg-blue-100/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">{acc.platform}{" / "}{acc.type}</span>
                            <span className="truncate">{acc.name}</span>
                          </div>))}
                      </div>
                    </div> : null}
                  {previewResult.value.new_accounts.length ? <div>
                      <div className="mb-2 flex items-center justify-between">
                        <div className="text-sm font-medium text-gray-900 dark:text-white">
                          {t('admin.accounts.crsNewAccounts')}
                          {" "}
                          <span className="ml-1 text-xs surface-muted">({previewResult.value.new_accounts.length})</span>
                        </div>
                        <div className="flex gap-2">
                          <button className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 surface-control"
                            type="button"
                            onClick={selectAll}>{t('admin.accounts.crsSelectAll')}</button>
                          <button className="text-xs hover:text-gray-600 surface-control surface-muted" type="button" onClick={selectNone}>{t('admin.accounts.crsSelectNone')}</button>
                        </div>
                      </div>
                      <div className="max-h-48 overflow-auto rounded-lg border border-[var(--surface-edge)] p-2">
                        {vFor(previewResult.value.new_accounts, (acc) => (<label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:surface-hover" key={acc.crs_account_id}>
                            <input className="rounded border-[var(--surface-edge)]"
                              type="checkbox"
                              checked={selectedIds.value.has(acc.crs_account_id)}
                              onChange={($event: any) => toggleSelect(acc.crs_account_id)} />
                            <span className="inline-block rounded bg-green-100/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">{acc.platform}{" / "}{acc.type}</span>
                            <span className="truncate text-sm surface-muted">{acc.name}</span>
                          </label>))}
                      </div>
                      <div className="mt-1 text-xs surface-muted">{t('admin.accounts.crsSelectedCount', { count: selectedIds.value.size })}</div>
                    </div> : null}
                  <div className="flex items-center gap-2 text-xs surface-muted">
                    <span>{t('admin.accounts.syncProxies')}:</span>
                    <span className={cls(form.sync_proxies ? 'text-green-600 dark:text-green-400' : 'surface-muted')}>{form.sync_proxies ? t('common.yes') : t('common.no')}</span>
                  </div>
                  {!previewResult.value.new_accounts.length ? <div className="rounded-lg surface-inset p-4 text-center text-sm surface-muted">
                      {t('admin.accounts.crsNoNewAccounts')}
                      {" "}
                      {previewResult.value.existing_accounts.length ? <span>
                          {t('admin.accounts.crsWillUpdate', { count: previewResult.value.existing_accounts.length })}
                        </span> : null}
                    </div> : null}
                </div> : currentStep.value === 'result' && result.value ? <div className="space-y-4">
                  <div className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-4">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.syncResult')}</div>
                    <div className="text-sm surface-muted">{t('admin.accounts.syncResultSummary', result.value)}</div>
                    {errorItems.value.length ? <div className="mt-2">
                        <div className="text-sm font-medium text-red-600 dark:text-red-400">{t('admin.accounts.syncErrors')}</div>
                        <div className="mt-2 max-h-48 overflow-auto rounded-lg surface-inset p-3 font-mono text-xs">
                          {vFor(errorItems.value, (item, idx) => (<div className="whitespace-pre-wrap" key={idx}>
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
