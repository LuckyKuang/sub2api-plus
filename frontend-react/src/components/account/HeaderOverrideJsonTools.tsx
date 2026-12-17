/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/HeaderOverrideJsonTools.vue
import { useSetup, ref, computed, nextTick, useI18n } from '@/lib/vueCompat'
const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) } return fn }
import { useAppStore } from '@/lib/vueCompatServices'
import { useClipboard } from '@/lib/vueCompatServices'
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
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()
    const { copyToClipboard } = useClipboard()

    // JSON 示例语言中立，且花括号会被 vue-i18n 消息编译器当作插值占位符解析
    // 导致渲染时抛 SyntaxError，因此不走 i18n。
    const IMPORT_JSON_PLACEHOLDER = '{"x-route": "primary", "x-relay-token": "..."}'

    const showImportPanel = ref(false)
    const importText = ref('')
    const importPanelRef = ref<HTMLElement | null>(null)
    const importTextareaRef = ref<HTMLTextAreaElement | null>(null)

    const hasNamedRows = computed(() => props.rows.some((row) => row.name.trim()))

    // 面板在弹窗滚动容器（.modal-body）内向下展开，可能落在当前视野之外，
    // 打开后必须主动滚入视野，否则看起来像点击无效。
    const toggleImportPanel = async () => {
      showImportPanel.value = !showImportPanel.value
      if (!showImportPanel.value) return
      await nextTick()
      importPanelRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      importTextareaRef.value?.focus({ preventScroll: true })
    }

    const closeImportPanel = () => {
      showImportPanel.value = false
      importText.value = ''
    }

    const applyImport = () => {
      const rows = parseHeaderOverridesJson(importText.value)
      if (rows === null) {
        appStore.showError(t('admin.accounts.headerOverride.importJsonInvalid'))
        return
      }
      emit('update:rows', rows)
      closeImportPanel()
    }

    const copyAsJson = () => {
      void copyToClipboard(serializeHeaderOverrideRows(props.rows))
    }

    return { toggleImportPanel, t, copyAsJson, IMPORT_JSON_PLACEHOLDER, applyImport, closeImportPanel, hasNamedRows, importPanelRef, importTextareaRef, importText, showImportPanel }
  }, props)
  const { toggleImportPanel, t, copyAsJson, IMPORT_JSON_PLACEHOLDER, applyImport, closeImportPanel, hasNamedRows, importPanelRef, importTextareaRef, importText, showImportPanel } = $s
  return (
    <>
      <button className="rounded-lg bg-primary-50/[0.15] px-3 py-1 text-xs text-primary-700 transition-colors hover:bg-primary-100/25 dark:bg-primary-900/30 dark:text-primary-400 dark:hover:bg-primary-900/50"
              type="button"
              onClick={toggleImportPanel}>{t('admin.accounts.headerOverride.importJson')}</button>
      <button className="rounded-lg bg-primary-50/[0.15] px-3 py-1 text-xs text-primary-700 transition-colors hover:bg-primary-100/25 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary-900/30 dark:text-primary-400 dark:hover:bg-primary-900/50"
              type="button"
              disabled={!hasNamedRows.value}
              onClick={copyAsJson}>{t('admin.accounts.headerOverride.copyJson')}</button>
      {showImportPanel.value ? <div className="w-full space-y-2" ref={__refSetter(importPanelRef)}>
                <textarea className="input font-mono text-xs"
                  rows={5}
                  placeholder={IMPORT_JSON_PLACEHOLDER}
                  value={importText.value ?? ''}
                  onChange={($event: any) => { importText.value = $event.target.value }}
                  ref={__refSetter(importTextareaRef)}></textarea>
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
