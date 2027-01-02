/* Shared quote state helpers for migrated pages. */
import { useEffect, useRef, useState } from 'react'
import { getKeyQuotes, type CatalogGroup } from '@/api/channels'

export function useGroupRateQuotes() {
  const [groups, setGroups] = useState<CatalogGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const requestRef = useRef(0)
  const controllerRef = useRef<AbortController | undefined>(undefined)

  async function refresh() {
    const current = ++requestRef.current
    controllerRef.current?.abort()
    controllerRef.current = new AbortController()
    setGroups([])
    setLoading(true)
    setFailed(false)
    try {
      const catalog = await getKeyQuotes({ signal: controllerRef.current.signal })
      if (current !== requestRef.current) return
      if (catalog.user_rate_status === 'unavailable') setFailed(true)
      else setGroups(catalog.groups)
    } catch {
      if (current === requestRef.current) setFailed(true)
    } finally {
      if (current === requestRef.current) setLoading(false)
    }
  }

  useEffect(() => () => {
    requestRef.current++
    controllerRef.current?.abort()
  }, [])

  return { groups, loading, failed, refresh }
}
