/** Formatting helpers shared by the dashboard distribution charts (identical in every legacy chart component). */
export const chartColors = ['#4f46e5', '#818cf8', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#a78bfa']

/** Flat translucent fill for line/area charts (single tone, no gradient). */
export const chartFill = (color: string, alpha = 0.24) => `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`

export const toFiniteNumber = (value: unknown): number => {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : 0
}

export const formatTokens = (value: number | undefined | null): string => {
  if (value === undefined || value === null) return '0'
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`
  return value.toLocaleString()
}

export const formatNumber = (value: number | null | undefined): string => toFiniteNumber(value).toLocaleString()

export const formatCost = (value: number | null | undefined): string => {
  const safeValue = toFiniteNumber(value)
  if (safeValue >= 1000) return (safeValue / 1000).toFixed(2) + 'K'
  if (safeValue >= 1) return safeValue.toFixed(2)
  if (safeValue >= 0.01) return safeValue.toFixed(3)
  return safeValue.toFixed(4)
}

export const formatDuration = (ms: number | null | undefined): string => {
  const safeMs = toFiniteNumber(ms)
  if (safeMs >= 1000) return `${(safeMs / 1000).toFixed(2)}s`
  return `${Math.round(safeMs)}ms`
}
