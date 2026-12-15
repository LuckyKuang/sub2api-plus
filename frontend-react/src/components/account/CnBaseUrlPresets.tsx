/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/CnBaseUrlPresets.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { CN_BASE_URL_PRESETS, type CnBaseUrlPreset } from './credentialsBuilder'
import { Select } from '@/components/common/Select'

interface Props {
  platform: 'kimi' | 'zhipu' | 'deepseek' | 'minimax' | 'stepfun'
  /** 当前已选账号类型，用于过滤和高亮匹配的预设 */
  mode?: 'payg' | 'coding'
  /** 当前已选 API 协议，用于过滤和高亮匹配的预设 */
  protocol?: 'adaptive' | 'chat_completions' | 'anthropic' | 'responses'
  /** 当前输入框中的 base url，用于高亮完全匹配项 */
  currentUrl?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CnBaseUrlPresets(props: Props) {
  const $s = useSetup((props: Props) => {


    // 国产供应商快捷端点：点击把预设地址（及对应账号类型/协议）回填到调用方。
    // 与 Grok 预设一致，仅作快速填充，输入框仍接受任意第三方转发地址。
    // 传入 protocol 时只显示该协议档的预设（协议 × 账号类型正交分档）。

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const presets = computed(() => {
      const all = CN_BASE_URL_PRESETS[props.platform] ?? []
      // 只按协议过滤：同协议下 payg/coding 两档都展示，点击即同时切换账号类型。
      if (props.protocol == null) return all
      return all.filter(p => p.protocol === props.protocol)
    })

    const isActive = (preset: CnBaseUrlPreset) =>
      (props.mode != null && preset.mode === props.mode) || preset.url === props.currentUrl

    const displayUrl = (url: string) => url.replace(/^https?:\/\//i, '')
    const { t } = useI18n()
    const stepRegion = computed(() => props.currentUrl?.startsWith('https://api.stepfun.ai/') ? 'global' : 'cn')
    const stepRegionOptions = computed(() => [
      { value: 'cn', label: t('admin.accounts.oauth.domestic.cn') },
      { value: 'global', label: t('admin.accounts.oauth.domestic.international') }
    ])
    function selectStepRegion(region: string | number | boolean | null | undefined) {
      const host = region === 'global' ? 'https://api.stepfun.ai/' : 'https://api.stepfun.com/'
      const preset = CN_BASE_URL_PRESETS.stepfun.find(p => p.mode === (props.mode || 'payg') && p.url.startsWith(host))
      if (preset) emit('select', preset)
    }

    return { t, selectStepRegion, isActive, emit, displayUrl, stepRegion, stepRegionOptions, presets }
  }, props)
  const { t, selectStepRegion, isActive, emit, displayUrl, stepRegion, stepRegionOptions, presets } = $s
  return (
    <>
      {props.platform === 'stepfun' ? <div className="space-y-2">
                <label className="input-label">{t('admin.accounts.oauth.domestic.region')}</label>
                <Select modelValue={stepRegion.value} options={stepRegionOptions.value} searchable={false} onUpdateModelValue={selectStepRegion} />
              </div> : <div className="flex flex-wrap gap-2">
                {vFor(presets.value, (preset) => (<button className={cls([
              'rounded-lg px-3 py-1 text-xs transition-colors',
              isActive(preset)
                ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                : 'surface-inset text-gray-700 hover:bg-primary-50/25 hover:text-primary-700 dark:text-gray-300 dark:hover:bg-primary-900/30 dark:hover:text-primary-400'
            ])}
                    type="button"
                    data-testid="cn-base-url-preset"
                    onClick={($event: any) => emit('select', preset)}
                    key={preset.mode + ':' + preset.protocol + ':' + preset.url}>{preset.label}{" ("}{displayUrl(preset.url)}{") "}</button>))}
              </div>}
    </>
  )
}
