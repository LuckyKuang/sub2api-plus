import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import './UserCardScroll.css'

/**
 * React port of Vue components/user/UserCardScroll.vue.
 * The viewport is widened by exactly its scrollbar so the reserved gutter never
 * shrinks the content.
 */
export function UserCardScroll({ label, children, className, ...rest }: { label?: string; children?: ReactNode; className?: string; 'data-testid'?: string }) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [scrollbarWidth, setScrollbarWidth] = useState(0)

  useLayoutEffect(() => {
    const measure = () => {
      const element = viewport.current
      if (element) setScrollbarWidth(Math.max(0, element.offsetWidth - element.clientWidth))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    if (viewport.current) observer.observe(viewport.current)
    if (content.current) observer.observe(content.current)
    return () => observer.disconnect()
  }, [])

  return <div className={'user-card-scroll-frame' + (className ? ' ' + className : '')} {...rest}>
    <div ref={viewport} className="user-card-scroll-viewport" style={{ '--user-card-scrollbar': `${scrollbarWidth}px` } as CSSProperties}
      aria-label={label} role={label ? 'region' : undefined} tabIndex={0}>
      <div ref={content} className="user-card-scroll-content">{children}</div>
    </div>
  </div>
}
