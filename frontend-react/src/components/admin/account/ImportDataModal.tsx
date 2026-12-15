/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/account/ImportDataModal.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) } return fn }
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/lib/vueCompatServices'
import type { AdminDataImportResult, AdminDataPayload } from '@/types'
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

export default function AccountImportDataModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      show: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const importing = ref(false)
    const files = ref<File[]>([])
    const dragDepth = ref(0)
    const dragActive = computed(() => dragDepth.value > 0)
    const hasCreatedData = ref(false)
    const result = ref<AdminDataImportResult | null>(null)

    const fileInput = ref<HTMLInputElement | null>(null)
    const selectedFilesLabel = computed(() => {
      if (files.value.length === 0) return ''
      if (files.value.length === 1) return files.value[0]?.name || ''
      return t('admin.accounts.selectedCount', { count: files.value.length })
    })
    const fileListTitle = computed(() => files.value.map((item) => item.name).join(', '))

    const warningItems = computed(() => result.value?.warnings || [])
    const errorItems = computed(() => result.value?.errors || [])

    watch(
      () => props.show,
      (open) => {
        if (open) {
          files.value = []
          dragDepth.value = 0
          hasCreatedData.value = false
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
      setSelectedFiles(target.files)
      target.value = ''
    }

    const handleClose = () => {
      if (importing.value) return
      if (hasCreatedData.value) {
        hasCreatedData.value = false
        emit('imported')
      }
      emit('close')
    }

    const isJsonFile = (sourceFile: File) => {
      const name = sourceFile.name.toLowerCase()
      return name.endsWith('.json') || sourceFile.type === 'application/json'
    }

    const setSelectedFiles = (sourceFiles: FileList | File[] | null | undefined) => {
      if (importing.value) return
      const incoming = Array.from(sourceFiles || [])
      const picked = incoming.filter(isJsonFile)
      if (!picked.length) {
        appStore.showError(t('admin.accounts.dataImportSelectFile'))
        return
      }
      if (picked.length < incoming.length) {
        appStore.showWarning(
          t('admin.accounts.dataImportIgnoredFiles', { count: incoming.length - picked.length })
        )
      }
      files.value = picked
      result.value = null
    }

    const handleDragEnter = () => {
      if (importing.value) return
      dragDepth.value += 1
    }

    const handleDragLeave = () => {
      dragDepth.value = Math.max(0, dragDepth.value - 1)
    }

    const handleDrop = (event: DragEvent) => {
      dragDepth.value = 0
      if (importing.value) return
      setSelectedFiles(event.dataTransfer?.files)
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
        reader.onerror = () => reject(reader.error || new Error('Failed to read file'))
        reader.readAsText(sourceFile)
      })
    }

    const SUPPORTED_DATA_TYPES = ['sub2api-data', 'sub2api-bundle']
    const SUPPORTED_DATA_VERSION = 1

    // 与后端 validateDataHeader 对齐:合并前逐文件校验,避免坏文件混入合并 payload 后
    // 报错无法定位来源,或绕过后端本会对单文件做的 type/version 检查。
    const isValidDataPayload = (payload: unknown): payload is AdminDataPayload => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
      const candidate = payload as Record<string, unknown>
      if (
        candidate.type !== undefined &&
        candidate.type !== '' &&
        !SUPPORTED_DATA_TYPES.includes(candidate.type as string)
      ) {
        return false
      }
      if (
        candidate.version !== undefined &&
        candidate.version !== 0 &&
        candidate.version !== SUPPORTED_DATA_VERSION
      ) {
        return false
      }
      return Array.isArray(candidate.proxies) && Array.isArray(candidate.accounts)
    }

    const mergeDataPayloads = (payloads: AdminDataPayload[]): AdminDataPayload => {
      const [firstPayload] = payloads
      if (payloads.length === 1 && firstPayload) return firstPayload

      return {
        type: payloads.find((item) => typeof item.type === 'string')?.type,
        version: payloads.find((item) => typeof item.version === 'number')?.version,
        exported_at: new Date().toISOString(),
        proxies: payloads.flatMap((item) => item.proxies),
        accounts: payloads.flatMap((item) => item.accounts),
        skipped_shadows: payloads.reduce((sum, item) => {
          const count = Number(item.skipped_shadows || 0)
          return Number.isFinite(count) ? sum + count : sum
        }, 0)
      }
    }

    const handleImport = async () => {
      if (files.value.length === 0) {
        appStore.showError(t('admin.accounts.dataImportSelectFile'))
        return
      }

      importing.value = true
      try {
        const dataPayloads: AdminDataPayload[] = []
        for (const sourceFile of files.value) {
          let parsed: unknown
          try {
            parsed = JSON.parse(await readFileAsText(sourceFile))
          } catch {
            appStore.showError(
              t('admin.accounts.dataImportParseFailedFile', { name: sourceFile.name })
            )
            return
          }
          if (!isValidDataPayload(parsed)) {
            appStore.showError(t('admin.accounts.dataImportInvalidFile', { name: sourceFile.name }))
            return
          }
          dataPayloads.push(parsed)
        }
        const dataPayload = mergeDataPayloads(dataPayloads)

        const res = await adminAPI.accounts.importData({
          data: dataPayload,
          skip_default_group_bind: true
        })

        result.value = res

        const msgParams: Record<string, unknown> = {
          account_created: res.account_created,
          account_failed: res.account_failed,
          proxy_created: res.proxy_created,
          proxy_reused: res.proxy_reused,
          proxy_failed: res.proxy_failed,
        }
        if (res.account_failed > 0 || res.proxy_failed > 0) {
          // 部分成功也创建了数据;弹窗关闭时通过 imported 通知父组件刷新列表
          if (res.account_created > 0 || res.proxy_created > 0) {
            hasCreatedData.value = true
          }
          appStore.showError(t('admin.accounts.dataImportCompletedWithErrors', msgParams))
        } else {
          appStore.showSuccess(t('admin.accounts.dataImportSuccess', msgParams))
          emit('imported')
        }
      } catch (error: any) {
        appStore.showError(error?.message || t('admin.accounts.dataImportFailed'))
      } finally {
        importing.value = false
      }
    }

    return { t, handleClose, handleImport, handleDragEnter, handleDragLeave, handleDrop, openFilePicker, handleFileChange, importing, dragActive, fileListTitle, selectedFilesLabel, files, fileInput, result, warningItems, errorItems }
  }, props)
  const { t, handleClose, handleImport, handleDragEnter, handleDragLeave, handleDrop, openFilePicker, handleFileChange, importing, dragActive, fileListTitle, selectedFilesLabel, files, fileInput, result, warningItems, errorItems } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.dataImportTitle')}
              width="normal"
              closeOnClickOutside
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" disabled={importing.value} onClick={handleClose}>{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="import-data-form" disabled={importing.value}>
                    {importing.value ? t('admin.accounts.dataImporting') : t('admin.accounts.dataImportButton')}
                  </button>
                </div></Fragment>}>
              <form className="space-y-4"
                id="import-data-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleImport($event) }}>
                <div className="text-sm surface-muted">{t('admin.accounts.dataImportHint')}</div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 text-xs text-amber-600 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-400">{t('admin.accounts.dataImportWarning')}</div>
                <div>
                  <label className="input-label">{t('admin.accounts.dataImportFile')}</label>
                  <div className={cls("flex items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 transition-colors", dragActive.value
                  ? 'border-primary-400 bg-primary-50/70 dark:border-primary-500 dark:bg-primary-900/20'
                  : 'border-[var(--surface-edge)] surface-inset')}
                    onDragEnter={($event: any) => { $event.preventDefault(); handleDragEnter($event) }}
                    onDragOver={($event: any) => { $event.preventDefault() }}
                    onDragLeave={($event: any) => { $event.preventDefault(); handleDragLeave($event) }}
                    onDrop={($event: any) => { $event.preventDefault(); handleDrop($event) }}>
                    <div className="min-w-0">
                      <div className="truncate text-sm surface-muted" title={fileListTitle.value}>{selectedFilesLabel.value || t('admin.accounts.dataImportSelectFile')}</div>
                      <div className="text-xs surface-muted">
                        {" JSON (.json) "}
                        {files.value.length > 1 ? <span>{" · "}{fileListTitle.value}</span> : null}
                      </div>
                    </div>
                    <button className="btn btn-secondary shrink-0" type="button" onClick={openFilePicker}>{t('common.chooseFile')}</button>
                  </div>
                  <input className="hidden" type="file" accept="application/json,.json" multiple onChange={handleFileChange} ref={__refSetter(fileInput)} />
                </div>
                {result.value ? <div className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-4">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.dataImportResult')}</div>
                    <div className="text-sm surface-muted">{t('admin.accounts.dataImportResultSummary', result.value)}</div>
                    {warningItems.value.length ? <div className="mt-2">
                        <div className="text-sm font-medium text-amber-600 dark:text-amber-400">{t('admin.accounts.dataImportWarnings')}</div>
                        <div className="mt-2 max-h-48 overflow-auto rounded-lg bg-amber-50/[0.15] p-3 font-mono text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                          {vFor(warningItems.value, (item, idx) => (<div className="whitespace-pre-wrap" key={idx}>{item.kind}{" "}{item.name || item.proxy_key || '-'}{" — "}{item.message}</div>))}
                        </div>
                      </div> : null}
                    {errorItems.value.length ? <div className="mt-2">
                        <div className="text-sm font-medium text-red-600 dark:text-red-400">{t('admin.accounts.dataImportErrors')}</div>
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
