/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/UpstreamRequestIdHeaderField.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { HelpTooltip } from '@/components/common/HelpTooltip'

interface HeaderExample {
  label: string
  header: string
  note?: string
}

interface Props {
  modelValue?: string
  onUpdateModelValue?: (value: string) => void
  platform?: string
  type?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UpstreamRequestIdHeaderField(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const model = computed<string>({ get: () => props.modelValue ?? '', set: value => { props.onUpdateModelValue?.(value) } })
    const { t } = useI18n()

    // 各平台官方 API 在响应头中声明请求标识的头名。
    const OFFICIAL_REQUEST_ID_HEADERS: Record<string, { platform: string; header: string }> = {
      openai: { platform: 'OpenAI', header: 'x-request-id' },
      anthropic: { platform: 'Anthropic', header: 'request-id' },
      gemini: { platform: 'Gemini', header: 'x-goog-request-id' },
      antigravity: { platform: 'Antigravity', header: 'x-goog-request-id' },
      grok: { platform: 'Grok', header: 'xai-request-id' }
    }

    // 只有 API Key 接入可能指向第三方中继；OAuth / Bedrock / Service Account 都直连官方。
    const examples = computed<HeaderExample[]>(() => {
      const items: HeaderExample[] = []
      if (props.type === 'apikey') {
        items.push({
          label: 'sub2api',
          header: 'X-Client-Request-ID',
          note: t('admin.accounts.upstreamRequestIdHeaderHelp.sub2apiNote')
        })
        items.push({ label: 'new-api / one-api', header: 'X-Oneapi-Request-Id' })
      }
      const official = props.platform ? OFFICIAL_REQUEST_ID_HEADERS[props.platform] : undefined
      if (official) {
        items.push({
          label: t('admin.accounts.upstreamRequestIdHeaderHelp.official', { platform: official.platform }),
          header: official.header
        })
      }
      return items
    })

    return { t, model, examples }
  }, props)
  const { t, model, examples } = $s
  return (
    <>
      <div className={cls(props.className)}>
              <div className="flex items-center">
                <label className="input-label">{t('admin.accounts.upstreamRequestIdHeader')}</label>
                <HelpTooltip widthClass="w-80">
                  <p>{t('admin.accounts.upstreamRequestIdHeaderHelp.intro')}</p>
                  {examples.value.length ? <Fragment><p className="mt-2 font-medium">{t('admin.accounts.upstreamRequestIdHeaderHelp.examplesTitle')}</p><ul className="mt-1 space-y-1.5">
                        {vFor(examples.value, (item) => (<li key={item.label}>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-gray-300">{item.label}</span>
                              <code className="select-all rounded surface-inset px-1.5 py-0.5 font-mono text-[11px] text-white">{item.header}</code>
                            </div>
                            {item.note ? <p className="mt-0.5 surface-muted">{item.note}</p> : null}
                          </li>))}
                      </ul></Fragment> : null}
                </HelpTooltip>
              </div>
              <input className="input"
                data-testid="upstream-request-id-header"
                type="text"
                placeholder={t('admin.accounts.upstreamRequestIdHeaderPlaceholder')}
                value={model.value ?? ''}
                onChange={($event: any) => { model.value = $event.target.value }} />
            </div>
    </>
  )
}
