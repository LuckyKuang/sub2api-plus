import { useEffect, useState } from 'react'

/** Keep canvas charts in sync with the same root class used by CSS themes. */
export function useDocumentDarkMode(): boolean {
  const root = typeof document === 'undefined' ? undefined : document.documentElement
  const [dark, setDark] = useState(() => root?.classList.contains('dark') ?? false)
  useEffect(() => {
    if (!root) return
    const sync = () => setDark(root.classList.contains('dark'))
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [root])
  return dark
}
