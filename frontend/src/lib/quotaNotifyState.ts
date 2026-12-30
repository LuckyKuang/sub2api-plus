import { useRef, useState } from 'react'
import { adminAPI } from '@/api/admin'
import { QUOTA_THRESHOLD_TYPE_FIXED, type QuotaThresholdType } from '@/constants/account'

export const QUOTA_NOTIFY_DIMS = ['daily', 'weekly', 'total'] as const
export type QuotaNotifyDim = (typeof QUOTA_NOTIFY_DIMS)[number]

interface DimState {
  enabled: boolean | null
  threshold: number | null
  thresholdType: QuotaThresholdType | null
}

type QuotaNotifyStateMap = Record<QuotaNotifyDim, DimState>

function createEmptyState(): QuotaNotifyStateMap {
  return {
    daily: { enabled: null, threshold: null, thresholdType: null },
    weekly: { enabled: null, threshold: null, thresholdType: null },
    total: { enabled: null, threshold: null, thresholdType: null },
  }
}

export function useQuotaNotifyState() {
  const [globalEnabled, setGlobalEnabled] = useState(false)
  const [state, setState] = useState<QuotaNotifyStateMap>(createEmptyState)
  const stateRef = useRef(state)
  stateRef.current = state

  const update = (next: QuotaNotifyStateMap) => {
    stateRef.current = next
    setState(next)
  }

  const setDim = (dim: QuotaNotifyDim, patch: Partial<DimState>) => {
    const current = stateRef.current
    update({ ...current, [dim]: { ...current[dim], ...patch } })
  }

  function loadGlobalState() {
    adminAPI.settings
      .getSettings()
      .then((settings) => {
        setGlobalEnabled(settings.account_quota_notify_enabled === true)
      })
      .catch(() => {
        setGlobalEnabled(false)
      })
  }

  function loadFromExtra(extra: Record<string, unknown> | null | undefined) {
    const next = createEmptyState()
    for (const d of QUOTA_NOTIFY_DIMS) {
      next[d].enabled = (extra?.[`quota_notify_${d}_enabled`] as boolean) ?? null
      next[d].threshold = (extra?.[`quota_notify_${d}_threshold`] as number) ?? null
      next[d].thresholdType = (extra?.[`quota_notify_${d}_threshold_type`] as QuotaThresholdType) ?? null
    }
    update(next)
  }

  function writeToExtra(extra: Record<string, unknown>, mode: 'create' | 'update') {
    for (const d of QUOTA_NOTIFY_DIMS) {
      const s = stateRef.current[d]
      if (s.enabled) {
        extra[`quota_notify_${d}_enabled`] = true
        if (s.threshold != null) {
          extra[`quota_notify_${d}_threshold`] = s.threshold
        } else if (mode === 'update') {
          delete extra[`quota_notify_${d}_threshold`]
        }
        extra[`quota_notify_${d}_threshold_type`] = s.thresholdType || QUOTA_THRESHOLD_TYPE_FIXED
      } else if (mode === 'update') {
        delete extra[`quota_notify_${d}_enabled`]
        delete extra[`quota_notify_${d}_threshold`]
        delete extra[`quota_notify_${d}_threshold_type`]
      }
    }
  }

  function reset() {
    update(createEmptyState())
  }

  return { globalEnabled, state, setDim, loadGlobalState, loadFromExtra, writeToExtra, reset }
}
