export const DEFAULT_CONSOLE_ACCENT = '#4f46e5'

export const DEFAULT_CONSOLE_PALETTE = {
  50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8',
  500: DEFAULT_CONSOLE_ACCENT, 600: '#4338ca', 700: '#3730a3', 800: '#312e81', 900: '#1e1b4b', 950: '#14123a'
} as const

export function normalizeConsoleAccent(value: unknown): string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : DEFAULT_CONSOLE_ACCENT
}

export function consoleAccentPalette(value: unknown): Record<string, string> {
  const color = normalizeConsoleAccent(value)
  const rgb = (hex: string) => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16))
  const channels = rgb(color)
  const light: Record<string, number> = { 50: .96, 100: .90, 200: .78, 300: .62, 400: .32 }
  const dark: Record<string, number> = { 600: .82, 700: .67, 800: .50, 900: .35, 950: .20 }
  return Object.fromEntries(Object.entries(DEFAULT_CONSOLE_PALETTE).map(([shade, hex]) => [shade,
    (color === DEFAULT_CONSOLE_ACCENT ? rgb(hex) : channels.map(channel =>
      Math.round(shade in light ? channel + (255 - channel) * light[shade]! : shade in dark ? channel * dark[shade]! : channel)
    )).join(' ')
  ]))
}

export function consolePrimaryColors(value: unknown, options: { alpha?: number; dark?: boolean } = {}): { foreground: string; end: string } {
  const palette = consoleAccentPalette(value)
  const alpha = Number.isFinite(options.alpha) ? Math.max(0, Math.min(1, options.alpha!)) : 1
  // Match the theme's --surface-solid channels. The text itself stays opaque;
  // interpolating black/white text with the surface text can erase contrast at
  // intermediate alpha, even when both fully opaque endpoints are readable.
  const surface = options.dark ? [36, 36, 36] : [255, 255, 255]
  // WCAG relative luminance: select the higher-contrast black/white foreground
  // after compositing the accent over the theme surface, then move the other
  // secondary accent shade away from that foreground at the same alpha.
  const [red, green, blue] = palette[500]!.split(' ').map((channel, index) => {
    const srgb = (Number(channel) * alpha + surface[index]! * (1 - alpha)) / 255
    return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4
  })
  const luminance = .2126 * red! + .7152 * green! + .0722 * blue!
  const blackContrast = (luminance + .05) / .05
  const whiteContrast = 1.05 / (luminance + .05)
  const blackText = blackContrast >= whiteContrast
  return { foreground: blackText ? '#000000' : '#ffffff', end: palette[blackText ? 400 : 600]! }
}
