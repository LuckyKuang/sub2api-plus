import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { getQualityArtifactUrl, type QualityResult } from '@/api/admin/qualityInspection'
import { Icon } from '@/components/common/Icon'

interface QualityArtifactPreviewProps {
  result: QualityResult
  title: string
  metadata?: ReactNode
  actions?: ReactNode
  onClose: () => void
}

export default function QualityArtifactPreview({ result, title, metadata, actions, onClose }: QualityArtifactPreviewProps) {
  const { t } = useTranslation()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const requestRef = useRef(0)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [url, setUrl] = useState('')
  const [size, setSize] = useState<{ width: number; height: number }>()
  const [available, setAvailable] = useState({ width: 0, height: 0 })
  const [failed, setFailed] = useState(false)
  const [fit, setFit] = useState(true)
  const [raw, setRaw] = useState(false)
  // Chromium renders a zoomed iframe at its display resolution (the frame's
  // devicePixelRatio follows the zoom), while a CSS transform rescales the
  // full-size layer on every animation frame and makes animated SVGs shimmer.
  const zoomSupported = useMemo(() => {
    try {
      return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('zoom', '0.5')
    } catch {
      return false
    }
  }, [])

  const clearTimeoutRef = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = null
  }, [])

  const cancel = useCallback(() => {
    requestRef.current++
    controllerRef.current?.abort()
    clearTimeoutRef()
  }, [clearTimeoutRef])

  const fail = useCallback(() => {
    cancel()
    setUrl('')
    setFailed(true)
  }, [cancel])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const request = ++requestRef.current
    clearTimeoutRef()
    setFailed(false)
    setRaw(false)
    setSize(undefined)
    setUrl('')
    timeoutRef.current = setTimeout(fail, 15000)
    try {
      const data = await getQualityArtifactUrl(result.id, { signal: controller.signal })
      if (request !== requestRef.current || controller.signal.aborted) return
      if (!data.url) return fail()
      setUrl(data.url)
    } catch {
      if (request === requestRef.current && !controller.signal.aborted) fail()
    }
  }, [clearTimeoutRef, fail, result.id])

  useEffect(() => {
    if (result.has_artifact) void reload()
    return cancel
  }, [cancel, reload, result.has_artifact])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const measure = () => setAvailable(prev => {
      const width = stage.clientWidth
      const height = stage.clientHeight
      return prev.width === width && prev.height === height ? prev : { width, height }
    })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [url, raw, failed, result.has_artifact])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frameWindow = frameRef.current?.contentWindow
      if (!frameWindow || event.source !== frameWindow || event.origin !== 'null') return
      const data = event.data
      if (data?.type === 'quality-preview-close') {
        onClose()
        return
      }
      if (data?.type !== 'quality-preview-size' || size) return
      if (![data.width, data.height].every(value => Number.isInteger(value) && value > 0 && value <= 16384)) return
      clearTimeoutRef()
      setSize({ width: data.width, height: data.height })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [clearTimeoutRef, onClose, size])

  const onLoad = () => {
    // Sandboxed HTTP error pages fire load without reporting their size.
    if (size) return
    clearTimeoutRef()
    timeoutRef.current = setTimeout(fail, 1500)
  }

  const width = Math.max(size?.width ?? 0, available.width)
  const height = Math.max(size?.height ?? 0, available.height)
  const scale = fit && size && available.width > 0 && available.height > 0
    ? Math.min(1, available.width / width, available.height / height)
    : 1
  const frameStyle: CSSProperties = { width, height }
  if (scale !== 1) {
    if (zoomSupported) frameStyle.zoom = scale
    else {
      frameStyle.transform = `scale(${scale})`
      frameStyle.transformOrigin = 'top left'
    }
  }

  return <article className="surface-subcard flex h-full min-h-0 min-w-0 flex-col overflow-hidden text-xs">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-edge)] px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2 surface-muted">
        <strong className="max-w-full truncate text-gray-900 dark:text-white" title={title}>{title}</strong>
        {metadata}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {result.has_artifact && <>
          {size && !raw && <button type="button" className="table-action" onClick={() => setFit(value => !value)}>{fit ? '100%' : t('admin.qualityInspection.fitArtifact')}</button>}
          {result.response && !failed && <button type="button" className="table-action" onClick={() => setRaw(value => !value)}>{raw ? t('admin.qualityInspection.showPreview') : t('admin.qualityInspection.rawResponse')}</button>}
          <button type="button" className="table-action" onClick={() => void reload()}><Icon name="refresh" size="sm" />{t('admin.qualityInspection.reloadArtifact')}</button>
        </>}
        {actions}
        <button type="button" className="table-action" onClick={onClose}><Icon name="x" size="sm" />{t('admin.qualityInspection.close')}</button>
      </div>
    </header>
    {failed && <p role="alert" className="p-3 text-red-600 dark:text-red-400">{t('admin.qualityInspection.artifactFailed')}</p>}
    {(raw || failed || !result.has_artifact) && <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-3">{result.response || result.error_code || '—'}</pre>}
    {result.has_artifact && !failed && !raw && <div ref={stageRef} className={`relative min-h-0 flex-1 bg-white ${fit ? 'overflow-hidden' : 'overflow-auto'}`}>
      {!size && <p role="status" className="absolute inset-0 grid place-items-center text-gray-600">{t('admin.qualityInspection.loading')}</p>}
      <div className="mx-auto overflow-hidden" style={{ width: width * scale, height: height * scale, marginTop: Math.max(0, (available.height - height * scale) / 2) }}>
        {url && <iframe key={requestRef.current} ref={frameRef} title={`${t('admin.qualityInspection.artifact')} · ${title}`} src={url} sandbox="allow-scripts"
          className={`block origin-top-left border-0 ${size ? '' : 'invisible'}`} style={frameStyle} onLoad={onLoad} onError={fail} />}
      </div>
    </div>}
  </article>
}
