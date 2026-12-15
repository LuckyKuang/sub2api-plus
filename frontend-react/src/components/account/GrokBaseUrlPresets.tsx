/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/GrokBaseUrlPresets.vue
import { useSetup, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { GROK_BASE_URL_PRESETS, type GrokBaseUrlPreset } from './credentialsBuilder'

export default function GrokBaseUrlPresets(props: any) {
  const $s = useSetup((props: any) => {


    // Grok 快捷端点：点击把预设地址填入调用方的输入框。
    // 仅是快速填充，不限制可填值——输入框仍接受任意第三方转发地址。
    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    const presetLabel = (preset: GrokBaseUrlPreset) =>
      preset.label ?? t(`admin.accounts.grokCustomBaseUrl.presets.${preset.labelKey}`)

    const displayUrl = (url: string) => url.replace(/^https?:\/\//i, '')

    return { emit, presetLabel, displayUrl }
  }, props)
  const { emit, presetLabel, displayUrl } = $s
  return (
    <>
      <div className={cls("flex flex-wrap gap-2", props.className)}>
              {vFor(GROK_BASE_URL_PRESETS, (preset) => (<button className="rounded-lg px-3 py-1 text-xs transition-colors hover:bg-primary-50/25 hover:text-primary-700 dark:hover:bg-primary-900/30 dark:hover:text-primary-400 surface-control surface-muted"
                  type="button"
                  data-testid="grok-base-url-preset"
                  onClick={($event: any) => emit('select', preset.url)}
                  key={preset.url}>{presetLabel(preset)}{" ("}{displayUrl(preset.url)}{") "}</button>))}
            </div>
    </>
  )
}
