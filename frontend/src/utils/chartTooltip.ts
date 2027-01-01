import { useEffect, useState } from 'react'
import { consoleCardAlpha } from './consoleAppearanceState'

/** Canvas overlays use the same arrowless card shape and palette as HTML panels. */
export function chartTooltipStyle(isDark: boolean) {
  return tooltipStyle(isDark, consoleCardAlpha.value)
}

export function useChartTooltipStyle(isDark: boolean) {
  const [alpha, setAlpha] = useState(consoleCardAlpha.value)
  useEffect(() => consoleCardAlpha.subscribe(() => setAlpha(consoleCardAlpha.value)), [])
  return tooltipStyle(isDark, alpha)
}

function tooltipStyle(isDark: boolean, alpha: number) {
  return {
    cornerRadius: 16,
    caretSize: 0,
    padding: 12,
    // Reading the shared ref also invalidates each chart's computed options
    // when the saved or previewed appearance changes while it stays mounted.
    backgroundColor: isDark ? `rgba(36, 36, 36, ${alpha})` : `rgba(255, 255, 255, ${alpha})`,
    titleColor: isDark ? '#ffffff' : '#272723',
    bodyColor: isDark ? '#a6a6a6' : '#54544e',
    footerColor: isDark ? '#ffffff' : '#272723',
    borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(230, 230, 225, 0.9)',
    borderWidth: 1,
  }
}
