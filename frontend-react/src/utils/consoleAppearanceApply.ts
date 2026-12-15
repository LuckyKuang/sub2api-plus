import type { ConsoleAppearance } from '@/types/appearance'
import { consoleAccentPalette, consolePrimaryColors } from './consoleAccent'
import { consoleCardAlpha } from './consoleAppearanceState'
import { resolveConsoleBackgroundURL } from './consoleAppearance'

let pendingImage: HTMLImageElement | undefined

function applyBackground(root: HTMLElement, url: string) {
  if (pendingImage) {
    pendingImage.onload = pendingImage.onerror = null
    pendingImage = undefined
  }
  root.removeAttribute('data-console-background')
  root.style.removeProperty('--console-custom-background-image')
  if (!url) return
  const image = new Image()
  pendingImage = image
  image.onload = () => {
    if (pendingImage !== image) return
    root.style.setProperty('--console-custom-background-image', 'url(' + JSON.stringify(url) + ')')
    root.setAttribute('data-console-background', '')
    pendingImage = undefined
  }
  image.onerror = () => { if (pendingImage === image) pendingImage = undefined }
  image.src = url
}

function fraction(value: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) / 100 : fallback
}

export function applyConsoleAppearance(appearance: ConsoleAppearance): void {
  const root = document.documentElement
  const alpha = 1 - fraction(appearance.card_transparency ?? 0, 0)
  consoleCardAlpha.value = alpha
  root.toggleAttribute('data-console-transparent-cards', alpha < 1)
  root.style.setProperty('--console-card-alpha', String(alpha))
  root.style.setProperty('--console-light-mask-alpha', String(fraction(appearance.light_mask, 0.3)))
  root.style.setProperty('--console-dark-mask-alpha', String(fraction(appearance.dark_mask, 0.48)))
  for (const [shade, channels] of Object.entries(consoleAccentPalette(appearance.accent_color))) {
    root.style.setProperty('--console-accent-' + shade, channels)
  }
  for (const dark of [false, true]) {
    const primary = consolePrimaryColors(appearance.accent_color, { alpha, dark })
    const prefix = dark ? '--console-primary-dark-' : '--console-primary-'
    root.style.setProperty(prefix + 'foreground', primary.foreground)
    root.style.setProperty(prefix + 'end', primary.end)
  }
  applyBackground(root, resolveConsoleBackgroundURL(appearance.background_url || ''))
}
