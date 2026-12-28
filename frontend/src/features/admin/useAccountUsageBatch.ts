import { useLayoutEffect, useRef, useState } from 'react'
import accountsAPI, { type BatchAccountUsageResponse } from '@/api/admin/accounts'
import { useMediaQuery } from '@/composables/useMediaQuery'
import type { Account, AccountUsageInfo } from '@/types'
import { buildAccountUsageRefreshKey } from '@/utils/accountUsageRefresh'
import { adminSupportContext, supportRequestGeneration, supportTransitioning } from '@/utils/adminSupportContext'

interface Snapshot {
  key: string
  time: number
  data?: AccountUsageInfo
  error?: string
  loading?: boolean
}
interface Request { key: string; force: boolean }
const cacheAge = 5 * 60_000
const usageKey = (row: Account) => [row.platform, row.type, buildAccountUsageRefreshKey(row)].join('|')

// The page owns the queue. Each account can independently replace or cancel
// its part of a batch when a new snapshot arrives or an active read starts.
export function useAccountUsageBatch(rows: Account[], failureMessage: string) {
  const desktop = useMediaQuery('(min-width: 768px)')
  const generation = supportRequestGeneration()
  const pending = useRef(new Map<number, Request>())
  const latest = useRef(new Map<number, Request>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [snapshots, setSnapshots] = useState<Record<number, Snapshot>>({})
  useLayoutEffect(() => { setSnapshots({}) }, [generation])
  const [manualRefreshToken, setManualRefreshToken] = useState(0)
  const writableScope = () => !supportTransitioning.value && !adminSupportContext.value && generation === supportRequestGeneration()

  useLayoutEffect(() => {
    const visible = new Set(rows.map(row => row.id))
    for (const id of latest.current.keys()) {
      if (visible.has(id)) continue
      pending.current.delete(id)
      latest.current.delete(id)
    }
  }, [rows])

  useLayoutEffect(() => {
    const queued = pending.current
    const requests = latest.current
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      queued.clear()
      requests.clear()
    }
  }, [generation, desktop])

  async function flush() {
    timer.current = null
    const batch = [...pending.current]
    pending.current.clear()
    if (!batch.length || !writableScope()) return
    const groups = [
      batch.filter(([, req]) => !req.force),
      batch.filter(([, req]) => req.force),
    ].filter(group => group.length > 0)
    await Promise.all(groups.map(async group => {
      let result: BatchAccountUsageResponse | null
      try {
        result = await accountsAPI.getBatchUsage(group.map(([id]) => id), group[0][1].force)
      } catch {
        result = null
      }
      if (!writableScope()) return
      const current = group.filter(([id, req]) => latest.current.get(id) === req)
      if (!current.length) return
      for (const [id] of current) latest.current.delete(id)
      const time = Date.now()
      setSnapshots(prev => {
        const next = { ...prev }
        for (const [id, { key }] of current) {
          // Transport failure leaves the last matching reading visible. It
          // must remain eligible for retry, even within the usual cache TTL.
          next[id] = result
            ? { key, time, data: result.usage?.[id], error: result.errors?.[id] }
            : { key, time: 0, data: prev[id]?.key === key ? prev[id].data : undefined, error: failureMessage }
        }
        return next
      })
    }))
  }

  function queue(account: Account, options?: { force?: boolean }) {
    if (!desktop || !writableScope()) return
    const id = account.id
    const key = usageKey(account)
    const cached = snapshots[id]
    if (!options?.force && !pending.current.get(id)?.force && cached?.key === key && cached.data && !cached.loading && !cached.error && Date.now() - cached.time < cacheAge) return
    const req = { key, force: !!options?.force || !!pending.current.get(id)?.force }
    pending.current.set(id, req)
    latest.current.set(id, req)
    setSnapshots(prev => ({ ...prev, [id]: { key, time: 0, loading: true, data: prev[id]?.key === key ? prev[id].data : undefined } }))
    if (timer.current === null) timer.current = setTimeout(() => void flush(), 0)
  }

  function props(row: Account) {
    const id = row.id
    const key = usageKey(row)
    const snapshot = snapshots[id]?.key === key ? snapshots[id] : undefined
    const supersede = () => {
      pending.current.delete(id)
      latest.current.delete(id)
    }
    return {
      manualRefreshToken,
      requestBatchedUsage: desktop ? queue : null,
      batchedUsage: snapshot?.data,
      batchedUsageLoading: snapshot?.loading,
      batchedUsageError: snapshot?.error,
      onUsageLoading: () => {
        supersede()
        setSnapshots(prev => ({ ...prev, [id]: { key, time: 0, data: snapshot?.data } }))
      },
      onUsageLoaded: (data: AccountUsageInfo) => {
        if (!writableScope() || snapshot?.data === data) return
        supersede()
        const time = Date.now()
        setSnapshots(prev => ({ ...prev, [id]: { key, time, data } }))
      },
    }
  }
  return { props, refresh: () => setManualRefreshToken(value => value + 1) }
}
