import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { sanitizeSvg } from '@/utils/sanitize'
import { Icon } from './Icon'

interface ImageUploadProps {
  value: string
  onChange: (next: string) => void
  mode?: 'image' | 'svg'
  size?: 'md' | 'sm'
  uploadLabel?: string
  removeLabel?: string
  hint?: string
  maxSize?: number
}

export default function ImageUpload({ value, onChange, mode = 'image', size = 'md', uploadLabel, removeLabel, hint, maxSize = 300 * 1024 }: ImageUploadProps) {
  const { t } = useTranslation()
  const [error, setError] = useState('')
  const reader = useRef<FileReader | null>(null)
  const small = size === 'sm'
  const svg = mode === 'svg'
  useEffect(() => () => reader.current?.abort(), [])
  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    setError('')
    if (!file) return
    reader.current?.abort()
    if (maxSize && file.size > maxSize) {
      setError(t('common.fileTooLargeKb', { size: (file.size / 1024).toFixed(1), max: (maxSize / 1024).toFixed(0) }))
      return
    }
    if (!svg && !file.type.startsWith('image/')) {
      setError(t('common.selectImageFile'))
      return
    }
    const next = new FileReader()
    reader.current = next
    next.onerror = () => setError(t('common.fileReadFailed'))
    next.onload = () => {
      if (typeof next.result === 'string' && next.result) onChange(svg ? next.result.trim() : next.result)
    }
    if (svg) next.readAsText(file)
    else next.readAsDataURL(file)
  }

  return <div className="flex items-start gap-4">
    <div className="flex-shrink-0">
      <div className={`flex items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-[var(--surface-edge)] surface-inset surface-decoration ${small ? 'h-14 w-14' : 'h-20 w-20'} ${value ? 'border-solid' : ''}`}>
        {value && svg ? <span className={`[&>svg]:h-full [&>svg]:w-full surface-muted ${small ? 'h-7 w-7' : 'h-12 w-12'}`} dangerouslySetInnerHTML={{ __html: sanitizeSvg(value) }} />
          : value ? <img src={value} alt="" className="h-full w-full object-contain" />
          : <svg aria-hidden="true" className={small ? 'h-5 w-5 surface-muted' : 'h-8 w-8 surface-muted'} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>}
      </div>
    </div>
    <div className="flex-1 space-y-2">
      <div className="flex items-center gap-2">
        <label className="btn btn-secondary btn-sm cursor-pointer">
          <input type="file" accept={svg ? '.svg' : 'image/*'} className="hidden" onChange={upload} />
          <Icon name="upload" className="mr-1.5" strokeWidth={2} />{uploadLabel || t('common.upload')}
        </label>
        {value && <button type="button" className="btn btn-secondary btn-sm text-red-600 hover:text-red-700 dark:text-red-400"
          onClick={() => { reader.current?.abort(); setError(''); onChange('') }}>
          <Icon name="trash" className="mr-1.5" strokeWidth={2} />{removeLabel || t('common.remove')}
        </button>}
      </div>
      {hint && <p className="text-xs surface-muted">{hint}</p>}
      {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    </div>
  </div>
}
