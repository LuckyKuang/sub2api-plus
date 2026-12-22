import { useState } from 'react'
import { Icon } from '@/components/common/Icon'

/** Port of Vue views/user/ImageTaskThumbnail.vue. */
export function ImageTaskThumbnail({ src, placeholder, compact, className }: { src: string; placeholder: string; compact?: boolean; className?: string }) {
  const [failedSrc, setFailedSrc] = useState('')
  if (src && failedSrc !== src) {
    return <img src={src} alt="" className={`block h-auto w-auto object-contain${className ? ` ${className}` : ''}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />
  }
  return <span className={`inline-flex items-center justify-center surface-muted${className ? ` ${className}` : ''}`} role={compact ? 'img' : undefined} aria-label={compact ? placeholder : undefined} title={compact ? placeholder : undefined}>
    {compact ? <Icon name="exclamationCircle" size="sm" /> : placeholder}
  </span>
}
