/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { APIMode, BodyOverrideMode, Provider } from '@/api/admin/channelMonitor'
import {
  supportsStreamProbe,
  API_MODE_RESPONSES,
  DEFAULT_GROK_MODEL,
  PROVIDER_GROK,
  PROVIDER_OPENAI,
} from '@/constants/channelMonitor'

interface HeaderRow {
  name: string
  value: string
}

interface Props {
  streamProbe?: boolean
  provider?: Provider
  apiMode?: APIMode
  extraHeaders: Record<string, string>
  bodyOverrideMode: BodyOverrideMode
  bodyOverride: Record<string, unknown> | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

function toRows(h: Record<string, string>): HeaderRow[] {
  const entries = Object.entries(h || {})
  if (entries.length === 0) return [{ name: '', value: '' }]
  return entries.map(([name, value]) => ({ name, value }))
}

function toMap(rows: HeaderRow[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const row of rows) {
    const name = row.name.trim()
    if (name === '') continue
    out[name] = row.value
  }
  return out
}

function isSameHeaderMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const ak = Object.keys(a)
  const bk = Object.keys(b || {})
  if (ak.length !== bk.length) return false
  for (const k of ak) {
    if (a[k] !== b[k]) return false
  }
  return true
}

function serializeBody(body: Record<string, unknown> | null): string {
  if (!body || Object.keys(body).length === 0) return ''
  return JSON.stringify(body, null, 2)
}

export default function MonitorAdvancedRequestConfig(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  // ---- Headers key-value rows ----

  const [headerRows, setHeaderRows] = useState<HeaderRow[]>(() => toRows(props.extraHeaders))
  const [headersError, setHeadersError] = useState('')
  const headerRowsRef = useRef(headerRows)
  headerRowsRef.current = headerRows

  useEffect(() => {
    // 外部重置时（切换平台 / 应用模板）同步行。
    // 同值不回写，避免每次 commit 都把行重排。
    if (!isSameHeaderMap(toMap(headerRowsRef.current), props.extraHeaders)) {
      setHeaderRows(toRows(props.extraHeaders))
    }
    setHeadersError('')
  }, [props.extraHeaders])

  function commitHeaders(rows = headerRowsRef.current) {
    // 空白 name + 空白 value 的行允许保留作为"占位新行"，不报错；
    // name 非空但 value 为空（或反之）都视为用户正在编辑，同样不报错。
    // 只在 name 里含冒号这种明显不合法时兜一下。
    for (const row of rows) {
      const name = row.name.trim()
      if (name === '') continue
      if (name.includes(':') || /\s/.test(name)) {
        setHeadersError(t('admin.channelMonitor.advanced.headerNameInvalid', { name }))
        return
      }
    }
    setHeadersError('')
    emit('update:extraHeaders', toMap(rows))
  }

  function addRow() {
    setHeaderRows(current => [...current, { name: '', value: '' }])
  }

  function removeRow(index: number) {
    const next = headerRowsRef.current.filter((_, i) => i !== index)
    const normalized = next.length ? next : [{ name: '', value: '' }]
    setHeaderRows(normalized)
    commitHeaders(normalized)
  }

  // ---- Body mode + JSON ----
  const [bodyText, setBodyText] = useState(() => serializeBody(props.bodyOverride))
  const bodyTextRef = useRef(bodyText)
  bodyTextRef.current = bodyText
  const [bodyError, setBodyError] = useState('')
  const previousBody = useRef(JSON.stringify(props.bodyOverride ?? null))

  useEffect(() => {
    const serialized = JSON.stringify(props.bodyOverride ?? null)
    if (serialized === previousBody.current) return
    previousBody.current = serialized
    setBodyText(serializeBody(props.bodyOverride))
    setBodyError('')
  }, [props.bodyOverride])

  function commitBody() {
    if (propsRef.current.bodyOverrideMode === 'off') {
      return
    }
    const trimmed = bodyTextRef.current.trim()
    if (trimmed === '') {
      emit('update:bodyOverride', null)
      setBodyError('')
      return
    }
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setBodyError(t('admin.channelMonitor.advanced.bodyJsonObjectError'))
        return
      }
      emit('update:bodyOverride', parsed as Record<string, unknown>)
      setBodyError('')
    } catch (e) {
      setBodyError(
        t('admin.channelMonitor.advanced.bodyJsonError') +
        ': ' +
        (e instanceof Error ? e.message : String(e))
      )
    }
  }

  function formatBody() {
    const trimmed = bodyTextRef.current.trim()
    if (trimmed === '') return
    try {
      const parsed = JSON.parse(trimmed)
      setBodyText(JSON.stringify(parsed, null, 2))
      setBodyError('')
      // 同步把校验过的对象提交，避免格式化后焦点未移走时父组件读到旧值
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        emit('update:bodyOverride', parsed as Record<string, unknown>)
      }
    } catch (e) {
      setBodyError(
        t('admin.channelMonitor.advanced.bodyJsonError') +
        ': ' +
        (e instanceof Error ? e.message : String(e))
      )
    }
  }

  function updateBodyMode(mode: BodyOverrideMode) {
    emit('update:bodyOverrideMode', mode)
    // 切换到 off 时清掉 body（提示用户）
    if (mode === 'off') {
      emit('update:bodyOverride', null)
    }
  }

  const bodyModeOptions: { value: BodyOverrideMode; label: string }[] = [
    { value: 'off', label: t('admin.channelMonitor.advanced.bodyModeOff') },
    { value: 'merge', label: t('admin.channelMonitor.advanced.bodyModeMerge') },
    { value: 'replace', label: t('admin.channelMonitor.advanced.bodyModeReplace') },
  ]

  function bodyModeButtonClass(mode: BodyOverrideMode): string {
    const active = props.bodyOverrideMode === mode
    if (active) {
      return 'border-primary-500 bg-primary-50/[0.15] text-primary-700 dark:bg-primary-500/[0.15] dark:text-primary-300 dark:border-primary-400'
    }
    return 'border-[var(--surface-edge)] surface-muted hover:border-primary-300'
  }

  const bodyModeHint = (() => {
    switch (props.bodyOverrideMode) {
      case 'merge':
        return t('admin.channelMonitor.advanced.bodyModeHintMerge')
      case 'replace':
        return t('admin.channelMonitor.advanced.bodyModeHintReplace')
      default:
        return t('admin.channelMonitor.advanced.bodyModeHintOff')
    }
  })()

  const bodyPlaceholder = (() => {
    if (props.provider === PROVIDER_OPENAI && props.apiMode === API_MODE_RESPONSES) {
      if (props.bodyOverrideMode === 'merge') {
        return '{\n  "max_output_tokens": 20\n}'
      }
      return '{\n  "model": "gpt-4o-mini",\n  "instructions": "You are a health check endpoint. Reply briefly.",\n  "input": "Reply with exactly: ok",\n  "max_output_tokens": 20\n}'
    }
    if (props.provider === PROVIDER_OPENAI || props.provider === PROVIDER_GROK) {
      if (props.bodyOverrideMode === 'merge') {
        return '{\n  "max_tokens": 20\n}'
      }
      const model = props.provider === PROVIDER_GROK ? DEFAULT_GROK_MODEL : 'gpt-4o-mini'
      return `{\n  "model": "${model}",\n  "messages": [{"role":"user","content":"Reply with exactly: ok"}],\n  "max_tokens": 20\n}`
    }
    if (props.bodyOverrideMode === 'merge') {
      return '{\n  "system": "You are Claude Code..."\n}'
    }
    return '{\n  "model": "claude-x",\n  "messages": [{"role":"user","content":"hi"}],\n  "max_tokens": 10\n}'
  })()

  return (
    <>
      <div className={cls("space-y-4", props.className)}>
        {supportsStreamProbe(props.provider) ? <div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox"
              checked={props.streamProbe}
              onChange={($event: any) => emit('update:streamProbe', ($event.target as HTMLInputElement).checked)} />
            {" "}
            {t('monitorCommon.streamProbe')}
          </label>
          <p className="mt-1 text-xs surface-muted">{t('monitorCommon.streamProbeHint')}</p>
        </div> : null}
        <div>
          <label className="input-label">{t('admin.channelMonitor.advanced.headers')}</label>
          <div className="space-y-1.5">
            {headerRows.map((row, i) => (<div className="flex items-center gap-2" key={i}>
              <input className="input w-52 flex-none font-mono text-xs"
                type="text"
                spellCheck="false"
                placeholder={t('admin.channelMonitor.advanced.headerNamePlaceholder')}
                onBlur={() => commitHeaders()}
                value={row.name ?? ''}
                onChange={($event: any) => { const name = $event.target.value; setHeaderRows(current => current.map((r, idx) => idx === i ? { ...r, name } : r)) }} />
              <input className="input flex-1 font-mono text-xs"
                type="text"
                spellCheck="false"
                placeholder={t('admin.channelMonitor.advanced.headerValuePlaceholder')}
                onBlur={() => commitHeaders()}
                value={row.value ?? ''}
                onChange={($event: any) => { const value = $event.target.value; setHeaderRows(current => current.map((r, idx) => idx === i ? { ...r, value } : r)) }} />
              <button className="flex-none rounded p-1 hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400 surface-control surface-muted"
                type="button"
                title={t('common.delete')}
                onClick={() => removeRow(i)}>
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path>
                </svg>
              </button>
            </div>))}
            <button className="inline-flex items-center gap-1 rounded border border-dashed border-[var(--surface-edge)] px-2 py-1 text-xs hover:border-primary-400 hover:text-primary-600 dark:hover:border-primary-500 dark:hover:text-primary-400 surface-control surface-muted"
              type="button"
              onClick={addRow}>
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
              </svg>
              {" "}
              {t('admin.channelMonitor.advanced.headerAddRow')}
            </button>
          </div>
          {headersError ? <p className="mt-1 text-xs text-red-500">{headersError}</p> : <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.advanced.headersHint')}</p>}
        </div>
        <div>
          <label className="input-label">{t('admin.channelMonitor.advanced.bodyMode')}</label>
          <div className="grid grid-cols-3 gap-3">
            {bodyModeOptions.map((opt) => (<button className={cls("rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors surface-control", bodyModeButtonClass(opt.value))}
              type="button"
              onClick={() => updateBodyMode(opt.value)}
              key={opt.value}>{opt.label}</button>))}
          </div>
          <p className="mt-1 text-xs surface-muted">{bodyModeHint}</p>
        </div>
        {props.bodyOverrideMode !== 'off' ? <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="input-label mb-0!">{t('admin.channelMonitor.advanced.bodyJson')}</label>
            <button className="text-xs text-primary-600 hover:underline disabled:cursor-not-allowed disabled:text-gray-400 disabled:no-underline dark:text-primary-400 surface-control"
              type="button"
              disabled={!bodyText.trim()}
              onClick={formatBody}>{t('admin.channelMonitor.advanced.bodyJsonFormat')}</button>
          </div>
          <textarea className="input font-mono text-xs"
            rows={10}
            placeholder={bodyPlaceholder}
            spellCheck="false"
            onBlur={commitBody}
            value={bodyText ?? ''}
            onChange={($event: any) => setBodyText($event.target.value)}
            style={{ whiteSpace: "pre", overflowWrap: "normal", overflowX: "auto" }}></textarea>
          {bodyError ? <p className="mt-1 text-xs text-red-500">{bodyError}</p> : <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.advanced.bodyJsonHint')}</p>}
        </div> : null}
      </div>
    </>
  )
}
