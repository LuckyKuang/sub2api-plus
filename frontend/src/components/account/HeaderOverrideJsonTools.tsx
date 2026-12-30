import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { useClipboard } from '@/hooks/useClipboard'
import {
  parseHeaderOverridesJson,
  serializeHeaderOverrideRows,
  type HeaderOverrideRow
} from './credentialsBuilder'

interface Props {
  rows: HeaderOverrideRow[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function HeaderOverrideJsonTools(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const { copyToClipboard } = useClipboard()

  // JSON 示例语言中立，且花括号会被 i18n 消息编译器当作插值占位符解析
  // 导致渲染时抛 SyntaxError，因此不走 i18n。
  const IMPORT_JSON_PLACEHOLDER = '{"x-route": "primary", "x-relay-token": "..."}'

  const [showImportPanel, setShowImportPanel] = useState(false)
  const [importText, setImportText] = useState('')
  const importPanelRef = useRef<HTMLDivElement | null>(null)
  const importTextareaRef = useRef<HTMLTextAreaElement | null>(null)

  const hasNamedRows = props.rows.some((row) => row.name.trim())

  // 面板在弹窗滚动容器（.modal-body）内向下展开，可能落在当前视野之外，
  // 打开后必须主动滚入视野，否则看起来像点击无效。
  const toggleImportPanel = () => {
    setShowImportPanel(value => !value)
  }
  useEffect(() => {
    if (!showImportPanel) return
    importPanelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    importTextareaRef.current?.focus({ preventScroll: true })
  }, [showImportPanel])

  const closeImportPanel = () => {
    setShowImportPanel(false)
    setImportText('')
  }

  const applyImport = () => {
    const rows = parseHeaderOverridesJson(importText)
    if (rows === null) {
      useAppStore.getState().showError(t('admin.accounts.headerOverride.importJsonInvalid'))
      return
    }
    emit('update:rows', rows)
    closeImportPanel()
  }

  const copyAsJson = () => {
    void copyToClipboard(serializeHeaderOverrideRows(props.rows))
  }

  return (
    <>
      <button className="rounded-lg bg-primary-50/[0.15] px-3 py-1 text-xs text-primary-700 transition-colors hover:bg-primary-100/25 dark:bg-primary-900/30 dark:text-primary-400 dark:hover:bg-primary-900/50"
        type="button"
        onClick={toggleImportPanel}>{t('admin.accounts.headerOverride.importJson')}</button>
      <button className="rounded-lg bg-primary-50/[0.15] px-3 py-1 text-xs text-primary-700 transition-colors hover:bg-primary-100/25 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary-900/30 dark:text-primary-400 dark:hover:bg-primary-900/50"
        type="button"
        disabled={!hasNamedRows}
        onClick={copyAsJson}>{t('admin.accounts.headerOverride.copyJson')}</button>
      {showImportPanel ? <div className="w-full space-y-2" ref={importPanelRef}>
        <textarea className="input font-mono text-xs"
          rows={5}
          placeholder={IMPORT_JSON_PLACEHOLDER}
          value={importText ?? ''}
          onChange={($event: any) => { setImportText($event.target.value) }}
          ref={importTextareaRef}></textarea>
        <div className="flex gap-2">
          <button className="rounded-lg bg-primary-600 px-3 py-1 text-xs text-white transition-colors hover:bg-primary-700"
            type="button"
            onClick={applyImport}>{t('admin.accounts.headerOverride.importJsonApply')}</button>
          <button className="rounded-lg px-3 py-1 text-xs transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
            type="button"
            onClick={closeImportPanel}>{t('admin.accounts.headerOverride.importJsonCancel')}</button>
        </div>
        <p className="text-xs surface-muted">{t('admin.accounts.headerOverride.importJsonHint')}</p>
      </div> : null}
    </>
  )
}
