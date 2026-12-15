/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/proxy/ImportDataModal.vue
import { useSetup, ref, computed, watch, useI18n, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/lib/vueCompatServices'
import type { AdminDataImportResult } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Emits {
  (e: 'close'): void
  (e: 'imported'): void
}

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) {
  let fn = __refCache.get(refObj)
  if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) }
  return fn
}

export default function ImportDataModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      show: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const importing = ref(false)
    const hasImportedData = ref(false)
    const file = ref<File | null>(null)
    const result = ref<AdminDataImportResult | null>(null)

    const fileInput = ref<HTMLInputElement | null>(null)
    const fileName = computed(() => file.value?.name || '')

    const errorItems = computed(() => result.value?.errors || [])

    watch(
      () => props.show,
      (open) => {
        if (open) {
          file.value = null
          hasImportedData.value = false
          result.value = null
          if (fileInput.value) {
            fileInput.value.value = ''
          }
        }
      }
    )

    const openFilePicker = () => {
      fileInput.value?.click()
    }

    const handleFileChange = (event: Event) => {
      const target = event.target as HTMLInputElement
      file.value = target.files?.[0] || null
    }

    const handleClose = () => {
      if (importing.value) return
      if (hasImportedData.value) {
        hasImportedData.value = false
        emit('imported')
      }
      emit('close')
    }

    const readFileAsText = async (sourceFile: File): Promise<string> => {
      if (typeof sourceFile.text === 'function') {
        return sourceFile.text()
      }

      if (typeof sourceFile.arrayBuffer === 'function') {
        const buffer = await sourceFile.arrayBuffer()
        return new TextDecoder().decode(buffer)
      }

      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(reader.error || new Error(t('common.fileReadFailed')))
        reader.readAsText(sourceFile)
      })
    }

    const handleImport = async () => {
      if (!file.value) {
        appStore.showError(t('admin.proxies.dataImportSelectFile'))
        return
      }

      importing.value = true
      try {
        const text = await readFileAsText(file.value)
        const dataPayload = JSON.parse(text)

        const res = await adminAPI.proxies.importData({ data: dataPayload })

        result.value = res

        const msgParams: Record<string, unknown> = {
          proxy_created: res.proxy_created,
          proxy_reused: res.proxy_reused,
          proxy_failed: res.proxy_failed
        }

        if (res.proxy_failed > 0) {
          hasImportedData.value ||= res.proxy_created > 0 || res.proxy_reused > 0
          appStore.showError(t('admin.proxies.dataImportCompletedWithErrors', msgParams))
        } else {
          hasImportedData.value = false
          appStore.showSuccess(t('admin.proxies.dataImportSuccess', msgParams))
          emit('imported')
        }
      } catch (error: any) {
        if (error instanceof SyntaxError) {
          appStore.showError(t('admin.proxies.dataImportParseFailed'))
        } else {
          appStore.showError(error?.message || t('admin.proxies.dataImportFailed'))
        }
      } finally {
        importing.value = false
      }
    }

    return { t, handleClose, handleImport, openFilePicker, handleFileChange, importing, fileName, fileInput, result, errorItems }
  }, props)
  const { t, handleClose, handleImport, openFilePicker, handleFileChange, importing, fileName, fileInput, result, errorItems } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.proxies.dataImportTitle')}
              width="normal"
              closeOnClickOutside
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" disabled={importing.value} onClick={handleClose}>{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="import-proxy-data-form" disabled={importing.value}>{importing.value ? t('admin.proxies.dataImporting') : t('admin.proxies.dataImportButton')}</button>
                </div></Fragment>}>
              <form className="space-y-4"
                id="import-proxy-data-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleImport($event) }}>
                <div className="text-sm surface-muted">{t('admin.proxies.dataImportHint')}</div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 text-xs text-amber-600 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-400">{t('admin.proxies.dataImportWarning')}</div>
                <div>
                  <label className="input-label">{t('admin.proxies.dataImportFile')}</label>
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm surface-muted">{fileName.value || t('admin.proxies.dataImportSelectFile')}</div>
                      <div className="text-xs surface-muted">JSON (.json)</div>
                    </div>
                    <button className="btn btn-secondary shrink-0" type="button" onClick={openFilePicker}>{t('common.chooseFile')}</button>
                  </div>
                  <input className="hidden" type="file" accept="application/json,.json" onChange={handleFileChange} ref={__refSetter(fileInput)} />
                </div>
                {result.value ? <div className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-4">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.proxies.dataImportResult')}</div>
                    <div className="text-sm surface-muted">{t('admin.proxies.dataImportResultSummary', result.value)}</div>
                    {errorItems.value.length ? <div className="mt-2">
                        <div className="text-sm font-medium text-red-600 dark:text-red-400">{t('admin.proxies.dataImportErrors')}</div>
                        <div className="mt-2 max-h-48 overflow-auto rounded-lg surface-inset p-3 font-mono text-xs">
                          {vFor(errorItems.value, (item, idx) => (<div className="whitespace-pre-wrap" key={idx}>{item.kind}{" "}{item.name || item.proxy_key || '-'}{" — "}{item.message}</div>))}
                        </div>
                      </div> : null}
                  </div> : null}
              </form>
            </BaseDialog>
    </>
  )
}
