import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { loadLocaleMessages } from '@/i18n'
import { TitleTooltip } from '@/components/common/TitleTooltip'
import MonitorPlatformManager from '../MonitorPlatformManager'
import { renderUser } from '@/features/user/__tests__/helpers'

const mocks = vi.hoisted(() => ({ catalog: vi.fn() }))
vi.mock('@/api/channelMonitorV2', async importOriginal => ({ ...await importOriginal<typeof import('@/api/channelMonitorV2')>(), getModelCatalog: mocks.catalog }))

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 40, y: 80, left: 40, top: 80, right: 280, bottom: 112, width: 240, height: 32, toJSON: () => ({}) } as DOMRect)
})
beforeEachReset()
function beforeEachReset() {
  mocks.catalog.mockResolvedValue({ items: [
    { platform: 'custom', model: 'Alpha', sources: ['success'], success_requests: 1, error_requests: 0 },
    { platform: 'custom', model: 'Beta', sources: ['error'], success_requests: 0, error_requests: 1 },
  ] })
}

const copy = {
  zh: {
    name: '单独展示\n保存后，此模型单独成行，继续参与监控统计。',
    other: '移至其他\n保存后，此模型合并至“其他”，仍参与监控统计。',
    exclude: '排除监控\n保存后，此模型不再显示，也不计入“其他”、平台汇总等任何监控统计。',
    restore: '恢复监控\n保存后恢复统计；全部模型模式下单独展示，指定模型模式下归入“其他”。',
  },
  en: {
    name: 'Show individually\nAfter saving, this model gets its own row and still counts toward monitoring statistics.',
    other: 'Move to Other\nAfter saving, this model joins Other and still counts toward monitoring statistics.',
    exclude: 'Exclude from monitoring\nAfter saving, this model is hidden and excluded from all monitoring statistics, including Other and platform totals.',
    restore: 'Restore monitoring\nAfter saving, this model counts again: it gets its own row in All models mode or joins Other in Selected models mode.',
  },
}

async function start(locale: 'zh' | 'en') {
  const onUpdateModelValue = vi.fn()
  await renderUser(<><MonitorPlatformManager modelValue={[{ platform: 'custom', enabled: true, models: ['Alpha'], model_display_mode: 'selected', excluded_models: ['Hidden'] }]} groupIds={[]} onUpdateModelValue={onUpdateModelValue} /><TitleTooltip /></>)
  await loadLocaleMessages(locale)
  await act(async () => { await i18next.changeLanguage(locale) })
  return { onUpdateModelValue }
}
async function show(button: HTMLElement, keyboard = false) {
  if (keyboard) button.focus()
  else fireEvent.pointerOver(button, { pointerType: 'mouse' })
  const card = await screen.findByRole('tooltip')
  expect(card).toHaveClass('title-tooltip', 'surface-panel')
  await waitFor(() => expect(button).toHaveAttribute('title', ''))
  expect(button.getAttribute('aria-describedby')?.split(' ')).toContain(card.id)
  return card
}
async function hide(button: HTMLElement) {
  button.blur(); fireEvent.pointerOut(button, { relatedTarget: document.body })
}

describe('approved model action tooltip semantics', () => {
  it.each(['zh', 'en'] as const)('shows all four action explanations in %s without editing config', async locale => {
    const { onUpdateModelValue } = await start(locale)
    for (const [category, action, keyboard] of [['named', 'other', false], ['named', 'exclude', true], ['other', 'name', false], ['excluded', 'restore', true]] as const) {
      fireEvent.click(document.querySelector(`[data-category="${category}"]`) as HTMLElement)
      const button = document.querySelector<HTMLElement>(`[data-action="${action}"]`)!
      expect((await show(button, keyboard)).textContent).toBe(copy[locale][action])
      await hide(button)
    }
    expect(onUpdateModelValue).not.toHaveBeenCalled()
  })

  it('updates the visible consequence and accessible label when language changes at runtime', async () => {
    const { onUpdateModelValue } = await start('zh')
    const button = document.querySelector<HTMLElement>('[data-action="exclude"]')!
    expect((await show(button)).textContent).toBe(copy.zh.exclude)
    await act(async () => { await i18next.changeLanguage('en') })
    expect((await screen.findByRole('tooltip')).textContent).toBe(copy.en.exclude)
    await waitFor(() => expect(button).toHaveAttribute('title', ''))
    expect(button).toHaveAttribute('aria-label', 'Exclude Alpha from display and all statistics')
    expect(onUpdateModelValue).not.toHaveBeenCalled()
  })
})
