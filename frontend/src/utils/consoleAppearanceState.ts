import { signal } from '@/lib/signal'

/** Shared with canvas renderers, which cannot resolve CSS custom properties. */
export const consoleCardAlpha = signal(1)
