import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

const styles = postcss.parse(['console.css', 'workspace.css', 'tabs.css']
  .map(file => readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', file), 'utf8'))
  .join('\n'))

function rule(selector: string): Rule {
  let found: Rule | undefined
  styles.walkRules(selector, candidate => {
    let parent = candidate.parent
    while (parent) {
      if (parent.type === 'atrule' && parent.name === 'media') return
      parent = parent.parent
    }
    found = candidate
  })
  if (!found) throw new Error(`Missing navigation rule: ${selector}`)
  return found
}

function value(selector: string, property: string): string | undefined {
  let result: string | undefined
  rule(selector).walkDecls(property, declaration => { result = declaration.value })
  return result
}

// Reference: the approved Chrome styling in the local UI unification plan.
// Keep navigation shells transparent, compact tabs accessible, and the user's
// configured accent/transparency independent of foreground readability.
describe('lightweight shared navigation', () => {
  it(':root .workspace-tabs--embedded removes only the embedded navigation frame', () => {
    expect(value(':root .workspace-tabs--embedded', 'background-color')).toBe('transparent')
    expect(value(':root .workspace-tabs--embedded', 'background-image')).toBe('none')
    expect(value(':root .workspace-tabs--embedded', 'border')).toBe('0')
    expect(value(':root .workspace-tabs--embedded', 'box-shadow')).toBe('none')
    const card = document.createElement('article')
    card.className = 'card surface-card'
    expect(card.matches(':root .workspace-tabs--embedded')).toBe(false)
    const panel = document.createElement('div')
    panel.className = 'surface-panel'
    expect(panel.matches(':root .workspace-tabs--embedded')).toBe(false)
    rule(':root .workspace-tabs--embedded').walkDecls(declaration => { expect(declaration.important).toBeFalsy() })
  })

  it('keeps standalone workspace tabs and pagination as rounded cards', () => {
    // A standalone tab strip carries the shared card class; pagination and the
    // table card keep their zone-card frame from surfaces.css.
    const surfaces = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../surfaces.css'), 'utf8')
    expect(surfaces).toContain(':root .app-main :is(.workspace-tabs:not(.workspace-tabs--embedded), .pagination-card, .table-scroll-container)')
    expect(surfaces).toContain('border: 1px solid var(--surface-edge)')
    expect(surfaces).toContain('background-color: var(--surface-solid)')
    expect(surfaces).toContain('box-shadow: var(--surface-shadow)')
  })

  it(':root .card-tabs removes only the navigation frame', () => {
    expect(value(':root .card-tabs', 'background-color')).toBe('transparent')
    expect(value(':root .card-tabs', 'background-image')).toBe('none')
    expect(value(':root .card-tabs', 'border')).toBe('0')
    expect(value(':root .card-tabs', 'box-shadow')).toBe('none')
    // A segmented tab strip sits inside a card, so it stays flat.
    expect(value(':root .card-tabs', 'border-radius')).toBe('0')
    const card = document.createElement('article')
    card.className = 'card surface-card'
    expect(card.matches(':root .card-tabs')).toBe(false)
    const panel = document.createElement('div')
    panel.className = 'surface-panel'
    expect(panel.matches(':root .card-tabs')).toBe(false)
    rule(':root .card-tabs').walkDecls(declaration => { expect(declaration.important).toBeFalsy() })
  })

  it.each(['.workspace-tab', '.card-tab'])('%s uses the reference compact shape with transparent inactive paint', selector => {
    // Tabs are controls: control radius and the shared control height.
    expect(value(selector, 'border-radius')).toBe('var(--surface-radius-control)')
    expect(value(selector, 'min-height')).toBe('var(--control-height)')
    expect(value(selector, 'font-size')).toBe('13px')
    expect(value(selector, 'font-weight')).toBe('600')
    expect(value(selector, 'border')).toBe('1px solid transparent')
    expect(value(selector, 'background-color')).toBe('transparent')
    expect(value(selector, 'box-shadow')).toBe('none')
    expect(value(selector, 'color')).toBe('var(--surface-muted)')
    expect(value(selector, 'height')).toBeUndefined()
  })

  it.each(['.workspace-tab', '.card-tab'])('%s keeps the inactive border transparent above theme base styles', selector => {
    const inactive = `${selector}[aria-selected="false"]`
    expect(value(inactive, 'border-color')).toBe('transparent')
    rule(inactive).walkDecls(declaration => { expect(declaration.important).toBeFalsy() })
    const tab = document.createElement('button')
    tab.className = selector.slice(1)
    tab.setAttribute('aria-selected', 'false')
    expect(tab.matches(inactive)).toBe(true)
    tab.setAttribute('aria-selected', 'true')
    expect(tab.matches(inactive)).toBe(false)
    expect(value(`${selector}[aria-selected="true"]`, 'border-color')).toBe('rgb(var(--console-accent-500, 79 70 229) / 45%)')
  })

  it('keeps long workspace tabs scrollable and long card-tab labels able to wrap', () => {
    expect(value('.workspace-tabs', 'overflow-x')).toBe('auto')
    expect(value('.workspace-tabs', 'padding')).toBe('3px')
    expect(value('.workspace-tab', 'white-space')).toBe('nowrap')
    expect(value('.workspace-tab', 'min-width')).toBe('max-content')
    expect(value(':where(.card-tabs)', 'flex-wrap')).toBe('wrap')
    expect(value(':where(.card-tabs)', 'padding')).toBe('3px')
    expect(value('.card-tab', 'max-width')).toBe('100%')
    expect(value('.card-tab', 'white-space')).toBe('normal')
    expect(value('.card-tab', 'overflow-wrap')).toBe('anywhere')
    for (const selector of ['.workspace-tabs', '.workspace-tab', ':where(.card-tabs)', '.card-tab']) {
      expect(value(selector, 'overflow')).not.toBe('hidden')
      expect(value(selector, 'overflow-y')).not.toBe('hidden')
    }
  })

  it.each(['.workspace-tab', '.card-tab'])('%s retains the selected accent and alpha without fading text or the outline', selector => {
    const selected = `${selector}[aria-selected="true"]`
    const fill = value(selected, selector === '.workspace-tab' ? 'background' : 'background-color')
    expect(fill).toBe('rgb(var(--console-accent-500, 79 70 229) / calc(.18 * var(--console-card-alpha, 1)))')
    expect(value(selected, 'border-color')).toBe('rgb(var(--console-accent-500, 79 70 229) / 45%)')
    expect(value(selected, 'color')).toBe('var(--console-accent-readable, var(--surface-text))')
    expect(value(selected, 'opacity')).toBeUndefined()
    expect(value(`${selector}:focus-visible`, 'outline')).toContain('--console-accent-500')
    expect(value(`${selector}:disabled`, 'cursor')).toBe('not-allowed')
  })

  it('removes card paint from sidebar links and footer controls without removing active or keyboard feedback', () => {
    const selector = '.sidebar .sidebar-link'
    expect(value(selector, 'border-radius')).toBe('var(--surface-radius-control)')
    expect(value(selector, 'border')).toBe('0')
    expect(value(selector, 'background-color')).toBe('transparent')
    expect(value(selector, 'background-image')).toBe('none')
    expect(value(selector, 'box-shadow')).toBe('none')
    expect(value(selector, 'color')).toBe('var(--surface-muted)')
    expect(value('.sidebar-link', 'min-height')).toBe('36px')
    expect(value('.sidebar-nav .sidebar-subnav .sidebar-link', 'min-height')).toBe('30px')
    expect(value('.sidebar-nav .sidebar-subnav .sidebar-link', 'font-size')).toBe('13px')
    // The current page wears the solid accent color with a soft glow.
    expect(value('.sidebar-nav .sidebar-link-active', 'background-color')).toBe('rgb(var(--console-accent-500, 79 70 229) / var(--console-card-alpha, 1))')
    expect(value('.sidebar-nav .sidebar-link-active', 'background-image')).toBeUndefined()
    expect(value('.sidebar-nav .sidebar-link-active', 'color')).toBe('var(--console-primary-foreground, #ffffff)')
    expect(value('.sidebar-nav .sidebar-link-active', 'box-shadow')).toBe('var(--surface-glow)')
    expect(value('.sidebar-nav .sidebar-link-active', 'font-weight')).toBe('700')
    expect(value('.sidebar-nav .sidebar-link-active:is(:hover, :focus-visible)', 'filter')).toBe('brightness(1.06)')
    // Hovering the active item keeps the accent fill; inactive items get a
    // translucent wash derived from the theme text color instead of the flat
    // neutral hover surface.
    expect(value('.sidebar-nav .sidebar-link-active:is(:hover, :focus-visible)', 'background-color')).toBe('rgb(var(--console-accent-500, 79 70 229) / var(--console-card-alpha, 1))')
    expect(value('.sidebar-nav .sidebar-link-active:is(:hover, :focus-visible)', 'color')).toBe('var(--console-primary-foreground, #ffffff)')
    expect(value('.dark .sidebar-nav .sidebar-link-active:is(:hover, :focus-visible)', 'color')).toBe('var(--console-primary-dark-foreground, #ffffff)')
    expect(value('.sidebar .sidebar-link:not(.sidebar-link-active):is(:hover, :focus-visible)', 'background-color')).toBe('color-mix(in srgb, var(--surface-text) 8%, transparent)')
    expect(value(':root.dark .sidebar .sidebar-link:not(.sidebar-link-active):is(:hover, :focus-visible)', 'background-color')).toBe('color-mix(in srgb, #ffffff 10%, transparent)')
    expect(value('.sidebar .sidebar-link:focus-visible', 'outline')).toContain('--console-accent-500')
    const container = document.createElement('aside')
    container.className = 'sidebar'
    container.innerHTML = '<nav class="sidebar-nav"><a class="sidebar-link"></a></nav><footer class="sidebar-footer"><button class="sidebar-link surface-control"></button></footer><a class="sidebar-brand-title"></a>'
    expect(container.querySelectorAll(selector)).toHaveLength(2)
    expect(container.querySelector('.sidebar-brand-title')!.matches(selector)).toBe(false)
    rule(selector).walkDecls(declaration => { expect(declaration.important).toBeFalsy() })
  })

  it('sets the desktop expanded and collapsed sidebar widths (240 / 64)', () => {
    expect(value(':root', '--shell-nav-width')).toBe('240px')
    expect(value(':root', '--shell-nav-collapsed')).toBe('64px')
    let collapsedNav: string | undefined
    styles.walkAtRules('media', atRule => {
      if (!atRule.params.includes('min-width: 1024px')) return
      atRule.walkRules('.app-layout.sidebar-is-collapsed', candidate => {
        candidate.walkDecls('--nav-col', declaration => { collapsedNav = declaration.value })
      })
    })
    expect(collapsedNav).toBe('var(--shell-nav-collapsed)')
  })
})
