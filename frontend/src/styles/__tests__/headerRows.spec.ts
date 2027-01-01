import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const parse = (file: string) => postcss.parse(readFileSync(resolve(root, file), 'utf8'))

function mediaOf(rule: Rule): string[] {
  const parents: string[] = []
  let parent: postcss.Container | postcss.Document | undefined = rule.parent as postcss.Container
  while (parent) {
    if (parent.type === 'atrule' && parent.name === 'media') parents.push(parent.params.replace(/\s+/g, ' ').trim())
    parent = parent.parent as postcss.Container | undefined
  }
  return parents
}

function findRule(stylesheet: postcss.Root, selector: string, media?: string): Rule {
  let found: Rule | undefined
  stylesheet.walkRules(rule => {
    if (!rule.selectors.includes(selector)) return
    const parents = mediaOf(rule)
    if (media === undefined ? parents.length === 0 : parents.includes(media)) found = rule
  })
  if (!found) throw new Error(`Missing rule: ${selector}${media ? ` @ ${media}` : ''}`)
  return found
}

function value(rule: Rule, property: string): string | undefined {
  let result: string | undefined
  rule.walkDecls(property, declaration => { result = declaration.value })
  return result
}

describe('compact multi-option header rows', () => {
  it('compresses the usage record tab and filter rows to the 60px ops header row', () => {
    const desktop = '(min-width: 1024px) and (min-height: 800px)'
    const admin = parse('features/admin/usageView.css')
    for (const selector of ['.usage-query-card > .section-head', '.usage-query-card > .usage-record-controls']) {
      const rule = findRule(admin, selector, desktop)
      expect(value(rule, 'padding-top')).toBe('12px')
      expect(value(rule, 'padding-bottom')).toBe('12px')
    }
    const user = parse('features/user/usagePage.css')
    const head = findRule(user, '.usage-records-workspace .section-head', desktop)
    expect(value(head, 'padding-top')).toBe('12px')
    expect(value(head, 'padding-bottom')).toBe('12px')
    const date = findRule(user, '.usage-records-workspace .usage-date')
    expect(value(date, 'padding-top')).toBe('0')
    expect(value(date, 'padding-bottom')).toBe('0')
    const tabs = findRule(parse('styles/tabs.css'), '.usage-detail-tabs.card-tabs')
    expect(value(tabs, 'min-height')).toBe('36px')
    expect(value(tabs, 'padding')).toBe('0')
  })

  it('compresses page-head cards that host tab switches on desktop', () => {
    const rule = findRule(parse('styles/templates.css'), '.page-head-card:has(.workspace-tabs)', '(min-width: 1024px)')
    expect(value(rule, 'padding-top')).toBe('12px')
    expect(value(rule, 'padding-bottom')).toBe('12px')
    expect(value(rule, 'gap')).toBe('12px 16px')
  })

  it('renders the image-task mode switch as a 36px standard tab row', () => {
    const modes = parse('features/user/imageTasks/modes.css')
    const track = findRule(modes, '.image-tasks-shell .mode-switcher-track')
    expect(value(track, 'padding')).toBe('0')
    expect(value(track, 'border')).toBe('0')
    expect(value(track, 'background')).toBe('transparent')
    const card = findRule(modes, '.image-tasks-shell .mode-card')
    expect(value(card, 'min-height')).toBe('36px')
    expect(value(card, 'font-size')).toBe('13px')
    expect(value(card, 'border-radius')).toBe('var(--surface-radius-control)')
    const layout = parse('components/layout/TablePageLayout.css')
    const head = findRule(layout, '.table-page-query-head')
    expect(value(head, 'display')).toBe('flex')
    expect(value(head, 'align-items')).toBe('center')
    expect(value(head, 'padding')).toBe('12px 20px')
    const mobile = findRule(layout, '.table-page-layout.mobile-mode .table-page-query-head')
    expect(value(mobile, 'padding')).toBe('12px 16px')
  })
})
