import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'motion.css'), 'utf8')
const ANIMATED_PANEL = '.surface-panel:not(.opacity-0):not(.invisible)'

function rule(selector: string): Rule {
  const root = postcss.parse(css)
  let found: Rule | undefined
  root.walkRules(selector, candidate => { found = candidate })
  if (!found) throw new Error(`Missing motion rule: ${selector}`)
  return found
}

// A surface-panel fade-in uses animation fill-mode `both`, which pins the final
// opacity:1 keyframe. Any panel that hides itself with opacity utilities must be
// excluded from that animation or it stays visible forever.
describe('surface-panel entrance motion', () => {
  it('animates only panels that are not hidden by opacity utilities', () => {
    expect(rule(ANIMATED_PANEL).toString()).toContain('animation: fadeIn 150ms ease both')

    const tooltip = document.createElement('div')
    tooltip.className = 'surface-panel opacity-0 group-hover:opacity-100'
    expect(tooltip.matches(ANIMATED_PANEL)).toBe(false)

    const stateBubble = document.createElement('div')
    stateBubble.className = 'surface-panel invisible opacity-0 group-hover/error:visible group-hover/error:opacity-100'
    expect(stateBubble.matches(ANIMATED_PANEL)).toBe(false)

    const mountedPanel = document.createElement('div')
    mountedPanel.className = 'surface-panel'
    expect(mountedPanel.matches(ANIMATED_PANEL)).toBe(true)
  })
})
