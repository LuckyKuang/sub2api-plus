import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { getConsoleAppearance, saveConsoleAppearance } from '@/api/admin/appearance'
import { defaultConsoleAppearance, type ConsoleAppearance } from '@/types/appearance'
import { BackgroundImageError, prepareConsoleBackground } from '@/utils/consoleBackground'
import { resolveConsoleBackgroundURL } from '@/utils/consoleAppearance'
import { DEFAULT_CONSOLE_ACCENT, normalizeConsoleAccent } from '@/utils/consoleAccent'
import { Button } from '@/components/common/primitives'

const id = 'console-appearance'
const presets = [
  [DEFAULT_CONSOLE_ACCENT,'accentDefault'], ['#14b8a6','accentTeal'], ['#6366f1','accentIndigo'],
  ['#a855f7','accentPurple'], ['#ec4899','accentPink'], ['#f59e0b','accentAmber'],
] as const
const themes = [
  { key:'light', mask:'light_mask', color:'244,245,251', card:'255,255,255' },
  { key:'dark', mask:'dark_mask', color:'31,31,31', card:'36,36,36' },
] as const
function normalize(value: ConsoleAppearance) {
  return { ...value, accent_color:normalizeConsoleAccent(value.accent_color), card_transparency:value.card_transparency ?? 0 }
}
export default function AppearanceSettingsCard({ active }: { active: boolean }) {
  const { t } = useTranslation()
  const label = (key:string) => t('admin.settings.appearance.'+key)
  const setPreview = useAppStore(state => state.setAppearancePreview)
  const publish = useAppStore(state => state.setAppearance)
  const toast = useAppStore(state => state.showToast)
  const [saved,setSaved] = useState<ConsoleAppearance | null>(null)
  const [draft,setDraft] = useState(defaultConsoleAppearance)
  const [hex,setHex] = useState(DEFAULT_CONSOLE_ACCENT.toUpperCase())
  const [previewing,setPreviewing] = useState(false)
  const [error,setError] = useState('')
  const [operation,setOperation] = useState<'loading'|'upload'|'saving'|null>('loading')
  const [attempt,setAttempt] = useState(0)
  const [image,setImage] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const revision = useRef(0)
  const disposed = useRef(false)
  const objectUrl = useRef('')
  const busy = !!operation
  const valid = /^#[0-9a-f]{6}$/i.test(hex)
  const dirty = !valid || JSON.stringify(draft) !== JSON.stringify(saved)
  const transparency = draft.card_transparency ?? 0
  const src = resolveConsoleBackgroundURL(draft.background_url || '')
  const release = useCallback(() => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = ''
  }, [])
  const reset = useCallback((value: ConsoleAppearance) => {
    setDraft(value)
    setHex(value.accent_color.toUpperCase())
    setImage(undefined)
    setPreviewing(false)
    setError('')
    release()
  }, [release])
  useEffect(() => {
    let stale = false
    disposed.current = false
    setOperation('loading')
    setError('')
    getConsoleAppearance().then(result => {
      if (stale) return
      const value = normalize(result)
      setSaved(value)
      reset(value)
    }).catch(() => { if (!stale) setError('loadFailed') }).finally(() => { if (!stale) setOperation(null) })
    return () => { stale = true; disposed.current = true; release(); setPreview(null) }
  }, [attempt, release, reset, setPreview])
  useEffect(() => {
    if (!active) { revision.current++; setPreviewing(false) }
  }, [active])
  useEffect(() => { setPreview(active && previewing ? draft : null) }, [active,previewing,draft,setPreview])
  function edit(patch:Partial<ConsoleAppearance>) {
    setDraft(current => ({...current,...patch}))
    setPreviewing(true)
  }
  function color(value:string) {
    setHex(value.toUpperCase())
    if (/^#[0-9a-f]{6}$/i.test(value)) edit({accent_color:value.toLowerCase()})
  }
  async function upload(event:ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const picked = input.files?.[0]
    if (!picked) return
    const before = revision.current
    setOperation('upload')
    setError('')
    try {
      const result = await prepareConsoleBackground(picked)
      if (disposed.current) return
      release()
      objectUrl.current = URL.createObjectURL(result.blob)
      setImage(result.dataURL)
      setDraft({...draft,background_url:objectUrl.current})
      setPreviewing(active && revision.current === before)
    } catch (err) {
      setError('imageError_'+(err instanceof BackgroundImageError ? err.reason : 'decode'))
    } finally { setOperation(null); input.value = '' }
  }
  async function save() {
    if (busy || !dirty || !valid) return
    setOperation('saving')
    setError('')
    const { light_mask,dark_mask,accent_color,card_transparency } = draft
    try {
      const value = normalize(await saveConsoleAppearance({light_mask,dark_mask,accent_color,card_transparency,...(image === undefined ? {} : {background_image:image})}))
      publish(value)
      if (disposed.current) return
      setSaved(value)
      reset(value)
      toast('success',label('saved'))
    } catch { setError('saveFailed') } finally { setOperation(null) }
  }
  const percent = (value:string) => edit({card_transparency:Math.max(0,Math.min(100,Math.round(Number(value))))})
  if (!active) return null
  return <section className="card workspace-shell" aria-labelledby={id+'-title'} aria-busy={busy}
    onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault() }}>
    <div className="section-head">
      <div className="card-header-stack">
        <h2 id={id+'-title'} className="text-lg font-semibold">{label('title')}</h2>
        <p className="mt-1 text-sm surface-muted">{label('description')}</p>
      </div>
    </div>
    <div className="section-body space-y-5">
      {operation === 'loading' && <p>{t('common.loading')}</p>}
      {saved && <>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="appearance-control-card">
            <div className="mb-3 flex items-center justify-between gap-3">
              <label htmlFor={id+'-accent'} className="text-sm font-medium">{label('accent')}</label>
              <Button variant="secondary" size="sm" data-testid="appearance-reset-accent" disabled={busy} onClick={() => color(DEFAULT_CONSOLE_ACCENT)}>{label('restore')}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input id={id+'-accent'} className="appearance-color-input" type="color" value={draft.accent_color} disabled={busy} aria-label={label('chooseAccent')} onChange={e => color(e.target.value)} />
              <input id={id+'-accent-hex'} className="input appearance-hex-input" value={hex} disabled={busy} maxLength={7} spellCheck={false} aria-label={label('accentHex')} aria-invalid={!valid} onChange={e => color(e.target.value.trim())} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">{presets.map(([value,key]) =>
              <button key={key} type="button" className="appearance-accent-swatch" style={{backgroundColor:value}} disabled={busy}
                aria-label={label(key)} title={label(key)} aria-pressed={draft.accent_color === value} onClick={() => color(value)}>{draft.accent_color === value && '✓'}</button>)}</div>
            <p className="mt-3 text-xs surface-muted">{label('accentHint')}</p>
            {!valid && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{label('accentInvalid')}</p>}
          </div>
          <div className="appearance-control-card">
            <div className="mb-3 flex items-center justify-between gap-3">
              <label htmlFor={id+'-transparency'} className="text-sm font-medium">{label('transparency')}</label>
              <Button variant="secondary" size="sm" data-testid="appearance-reset-transparency" disabled={busy} onClick={() => percent('0')}>{label('restore')}</Button>
            </div>
            <div className="flex items-center gap-3">
              <input id={id+'-transparency'} className="min-w-0 flex-1" type="range" min="0" max="100" value={transparency} disabled={busy} onChange={e => percent(e.target.value)} />
              <div className="flex shrink-0 items-center gap-1">
                <input id={id+'-transparency-number'} className="input appearance-percent-input" type="number" min="0" max="100" value={transparency}
                  disabled={busy} aria-label={label('transparency')} onChange={e => percent(e.target.value)} /><span className="text-sm surface-muted">%</span>
              </div>
            </div>
            <div className="mt-2 flex justify-between gap-3 text-xs surface-muted"><span>{label('opaque')}</span><span>{label('transparent')}</span></div>
            <p className="mt-3 text-xs surface-muted">{label('transparencyHint')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={file} className="sr-only" tabIndex={-1} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} aria-label={label('upload')} onChange={upload} />
          <Button variant="secondary" disabled={busy} onClick={() => file.current?.click()}>{label(operation === 'upload' ? 'processing' : 'upload')}</Button>
          <Button variant="secondary" data-testid="appearance-reset-background" disabled={busy} onClick={() => {
            release(); edit({background_url:'',light_mask:30,dark_mask:48}); setImage(saved.background_url ? '' : undefined); setError('')
          }}>{label('restore')}</Button>
        </div>
        <p className="text-xs surface-muted">{label('uploadHint')}</p>
        <div className="grid gap-4 sm:grid-cols-2">{themes.map(theme => <div key={theme.key} className={'appearance-preview appearance-preview-'+theme.key}>
          {src && <img key={src} alt="" src={src} className="absolute inset-0 h-full w-full object-cover" onError={e => { e.currentTarget.style.visibility='hidden' }} />}
          {draft.background_url && <div className="absolute inset-0" style={{backgroundColor:'rgba('+theme.color+','+draft[theme.mask]/100+')'}} />}
          <div className="appearance-sample-card" style={{backgroundColor:'rgba('+theme.card+','+(100-transparency)/100+')'}}>
            <span className="text-xs opacity-75">{label(theme.key)}</span>
            <p className="mt-2 font-semibold">{label('sample')}</p>
            <div className="mt-3 h-1.5 w-20 rounded-full" style={{backgroundColor:draft.accent_color}} />
          </div>
        </div>)}</div>
        <div className="grid gap-5 sm:grid-cols-2">{themes.map(({mask}) => <div key={mask}>
          <div className="mb-2 flex justify-between gap-2 text-sm font-medium surface-muted">
            <label htmlFor={id+'-'+mask}>{label(mask)}</label><output htmlFor={id+'-'+mask}>{draft[mask]}%</output>
          </div>
          <input id={id+'-'+mask} className="w-full" type="range" min="0" max="100" value={draft[mask]} disabled={busy || !draft.background_url} onChange={e => edit({[mask]:Number(e.target.value)})} />
        </div>)}</div>
        {previewing && <p role="status" className="text-sm text-primary-700 dark:text-primary-300">{label('previewNotice')}</p>}
        <div className="flex flex-wrap gap-3">
          <Button disabled={busy || !dirty || !valid} onClick={() => void save()}>{operation === 'saving' ? t('common.saving') : label('save')}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setPreviewing(!previewing)}>{label(previewing ? 'stopPreview' : 'preview')}</Button>
          <Button variant="secondary" disabled={busy || !dirty} onClick={() => reset(saved)}>{label('discard')}</Button>
        </div>
      </>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{label(error)}</p>}
      {!busy && !saved && <Button variant="secondary" onClick={() => setAttempt(attempt+1)}>{label('retry')}</Button>}
    </div>
  </section>
}
