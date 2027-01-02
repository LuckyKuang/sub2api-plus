import { useEffect } from 'react'

const appearanceOwners = new Map<Element, number>()

export function useProductAppearance(enabled: () => boolean = () => true): void {
  useEffect(() => {
    let owned = false
    const release = () => {
      if (!owned) return
      owned = false
      const root = document.documentElement
      const remaining = (appearanceOwners.get(root) ?? 1) - 1
      if (remaining > 0) appearanceOwners.set(root, remaining)
      else {
        appearanceOwners.delete(root)
        root.removeAttribute('data-product-ui')
      }
    }
    if (enabled()) {
      owned = true
      const root = document.documentElement
      appearanceOwners.set(root, (appearanceOwners.get(root) ?? 0) + 1)
      root.setAttribute('data-product-ui', '')
    }
    return release
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
