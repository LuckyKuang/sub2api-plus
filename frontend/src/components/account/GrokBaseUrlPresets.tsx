import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { GROK_BASE_URL_PRESETS, type GrokBaseUrlPreset } from './credentialsBuilder'

export default function GrokBaseUrlPresets(props: any) {
  const { t } = useTranslation()

  // Grok 快捷端点：点击把预设地址填入调用方的输入框。
  // 仅是快速填充，不限制可填值——输入框仍接受任意第三方转发地址。
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const presetLabel = (preset: GrokBaseUrlPreset) =>
    preset.label ?? t(`admin.accounts.grokCustomBaseUrl.presets.${preset.labelKey}`)

  const displayUrl = (url: string) => url.replace(/^https?:\/\//i, '')

  return (
    <div className={cls("flex flex-wrap gap-2", props.className)}>
      {GROK_BASE_URL_PRESETS.map(preset => (
        <button className="rounded-lg px-3 py-1 text-xs transition-colors hover:bg-primary-50/25 hover:text-primary-700 dark:hover:bg-primary-900/30 dark:hover:text-primary-400 surface-control surface-muted"
          type="button"
          data-testid="grok-base-url-preset"
          onClick={() => emit('select', preset.url)}
          key={preset.url}>{presetLabel(preset)}{" ("}{displayUrl(preset.url)}{") "}</button>
      ))}
    </div>
  )
}
