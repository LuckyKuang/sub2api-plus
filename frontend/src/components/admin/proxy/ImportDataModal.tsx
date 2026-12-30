/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/stores/app'
import type { AdminDataImportResult } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  show: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ImportDataModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [importing, setImporting] = useState(false)
  const [hasImportedData, setHasImportedData] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<AdminDataImportResult | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const fileName = file?.name || ''
  const errorItems = result?.errors || []

  useEffect(() => {
    if (!props.show) return
    setFile(null)
    setHasImportedData(false)
    setResult(null)
    if (fileInput.current) {
      fileInput.current.value = ''
    }
  }, [props.show])

  const openFilePicker = () => {
    fileInput.current?.click()
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const target = event.target as HTMLInputElement
    setFile(target.files?.[0] || null)
  }

  const handleClose = () => {
    if (importing) return
    if (hasImportedData) {
      setHasImportedData(false)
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
    if (!file) {
      useAppStore.getState().showError(t('admin.proxies.dataImportSelectFile'))
      return
    }

    setImporting(true)
    try {
      const text = await readFileAsText(file)
      const dataPayload = JSON.parse(text)

      const res = await adminAPI.proxies.importData({ data: dataPayload })

      setResult(res)

      const msgParams: Record<string, unknown> = {
        proxy_created: res.proxy_created,
        proxy_reused: res.proxy_reused,
        proxy_failed: res.proxy_failed
      }

      if (res.proxy_failed > 0) {
        setHasImportedData(prev => prev || res.proxy_created > 0 || res.proxy_reused > 0)
        useAppStore.getState().showError(t('admin.proxies.dataImportCompletedWithErrors', msgParams))
      } else {
        setHasImportedData(false)
        useAppStore.getState().showSuccess(t('admin.proxies.dataImportSuccess', msgParams))
        emit('imported')
      }
    } catch (error: any) {
      if (error instanceof SyntaxError) {
        useAppStore.getState().showError(t('admin.proxies.dataImportParseFailed'))
      } else {
        useAppStore.getState().showError(error?.message || t('admin.proxies.dataImportFailed'))
      }
    } finally {
      setImporting(false)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.proxies.dataImportTitle')}
        width="normal"
        closeOnClickOutside
        onClose={handleClose}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" type="button" disabled={importing} onClick={handleClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" type="submit" form="import-proxy-data-form" disabled={importing}>{importing ? t('admin.proxies.dataImporting') : t('admin.proxies.dataImportButton')}</button>
        </div></Fragment>}>
        <form className="space-y-4"
          id="import-proxy-data-form"
          onSubmit={($event: any) => { $event.preventDefault(); handleImport() }}>
          <div className="text-sm surface-muted">{t('admin.proxies.dataImportHint')}</div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 text-xs text-amber-600 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-400">{t('admin.proxies.dataImportWarning')}</div>
          <div>
            <label className="input-label">{t('admin.proxies.dataImportFile')}</label>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm surface-muted">{fileName || t('admin.proxies.dataImportSelectFile')}</div>
                <div className="text-xs surface-muted">JSON (.json)</div>
              </div>
              <button className="btn btn-secondary shrink-0" type="button" onClick={openFilePicker}>{t('common.chooseFile')}</button>
            </div>
            <input className="hidden" type="file" accept="application/json,.json" onChange={handleFileChange} ref={fileInput} />
          </div>
          {result ? <div className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-4">
            <div className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.proxies.dataImportResult')}</div>
            <div className="text-sm surface-muted">{t('admin.proxies.dataImportResultSummary', result as unknown as Record<string, unknown>)}</div>
            {errorItems.length ? <div className="mt-2">
              <div className="text-sm font-medium text-red-600 dark:text-red-400">{t('admin.proxies.dataImportErrors')}</div>
              <div className="mt-2 max-h-48 overflow-auto rounded-lg surface-inset p-3 font-mono text-xs">
                {errorItems.map((item, idx) => (<div className="whitespace-pre-wrap" key={idx}>{item.kind}{" "}{item.name || item.proxy_key || '-'}{" — "}{item.message}</div>))}
              </div>
            </div> : null}
          </div> : null}
        </form>
      </BaseDialog>
    </>
  )
}
