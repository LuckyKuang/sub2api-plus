/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/OpenCodeGoProtocolRulesEditor.vue
import { useSetup, computed, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { createStableObjectKeyResolver } from '@/utils/stableObjectKey'
import {
  cloneOpenCodeGoProtocolRules,
  defaultProviderProtocolRules,
  providerHasModelCatalog,
  providerNativeProtocols,
  type CnNativeApiProtocol,
  type OpenCodeGoProtocolRule
} from '@/components/account/credentialsBuilder'
import { Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'

interface Props {
  rows: OpenCodeGoProtocolRule[]
  platform?: string
  plan?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpenCodeGoProtocolRulesEditor(rawProps: Props) {
  const props = withDefaults(rawProps, {
  platform: 'opencode_go',
  plan: 'go'
})
  const $s = useSetup((props: Props) => {


    // 按模型分流的供应商（OpenCode 与后端新登记的聚合平台）的分流规则编辑器；
    // 默认规则与可选协议来自平台清单中该供应商 / 接入模式的 profile。

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const getRowKey = createStableObjectKeyResolver<OpenCodeGoProtocolRule>('opencode-go-protocol-rule')

    const addRow = () => {
      emit('update:rows', [...props.rows, { pattern: '', protocol: 'chat_completions' }])
    }

    const removeRow = (index: number) => {
      emit('update:rows', props.rows.filter((_, i) => i !== index))
    }

    const PROTOCOL_ORDER: Array<{ value: CnNativeApiProtocol; labelKey: string }> = [
      { value: 'chat_completions', labelKey: 'chatCompletions' },
      { value: 'responses', labelKey: 'responses' },
      { value: 'anthropic', labelKey: 'anthropic' }
    ]

    // 仅列出该接入模式提供原生端点的协议；已有规则使用的协议保留，避免编辑时丢值。
    const protocolOptions = computed(() => {
      const supported = new Set<CnNativeApiProtocol>(providerNativeProtocols(props.platform, props.plan))
      for (const row of props.rows) {
        supported.add(row.protocol)
        for (const protocol of row.extraProtocols ?? []) supported.add(protocol)
      }
      const options = PROTOCOL_ORDER.filter(option => supported.has(option.value))
      return options.length > 0 ? options : PROTOCOL_ORDER
    })

    const hasModelCatalog = computed(() => providerHasModelCatalog(props.platform))

    // 规则的协议集合：首选协议 + 也支持的协议；入站协议在集合中时同协议直通。
    const hasExtraProtocol = (row: OpenCodeGoProtocolRule, protocol: CnNativeApiProtocol) =>
      row.extraProtocols?.includes(protocol) ?? false

    const setExtraProtocols = (row: OpenCodeGoProtocolRule, extra: CnNativeApiProtocol[]) => {
      if (extra.length > 0) row.extraProtocols = extra
      else delete row.extraProtocols
    }

    const toggleExtraProtocol = (row: OpenCodeGoProtocolRule, protocol: CnNativeApiProtocol) => {
      const extra = row.extraProtocols ?? []
      setExtraProtocols(
        row,
        extra.includes(protocol)
          ? extra.filter(item => item !== protocol)
          : PROTOCOL_ORDER.map(option => option.value).filter(value => value === protocol || extra.includes(value))
      )
    }

    // 切换首选协议：新协议原本就在“也支持”中时只调换顺序（原首选转入“也支持”），
    // 否则替换原首选协议。
    const setPrimaryProtocol = (row: OpenCodeGoProtocolRule, protocol: CnNativeApiProtocol) => {
      const previous = row.protocol
      if (protocol === previous) return
      const extra = row.extraProtocols ?? []
      row.protocol = protocol
      if (!extra.includes(protocol)) return
      const set = new Set<CnNativeApiProtocol>([...extra.filter(item => item !== protocol), previous])
      setExtraProtocols(row, PROTOCOL_ORDER.map(option => option.value).filter(value => set.has(value)))
    }

    const restoreDefaults = () => {
      emit('update:rows', cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(props.platform, props.plan)))
    }

    return { t, restoreDefaults, getRowKey, setPrimaryProtocol, removeRow, hasExtraProtocol, toggleExtraProtocol, addRow, protocolOptions, hasModelCatalog }
  }, props)
  const { t, restoreDefaults, getRowKey, setPrimaryProtocol, removeRow, hasExtraProtocol, toggleExtraProtocol, addRow, protocolOptions, hasModelCatalog } = $s
  return (
    <>
      <div className={cls(props.className)}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="input-label mb-0">{t('admin.accounts.opencodeGo.protocolRules.title')}</label>
                <button className="text-xs text-primary-600 hover:text-primary-700 dark:text-primary-400 surface-control"
                  type="button"
                  onClick={restoreDefaults}>{t('admin.accounts.opencodeGo.protocolRules.restoreDefaults')}</button>
              </div>
              <p className="input-hint mb-2">{t('admin.accounts.opencodeGo.protocolRules.hint')}</p>
              {props.rows.length > 0 ? <div className="mb-2 space-y-2">
                  {vFor(props.rows, (row, index) => (<div key={getRowKey(row)}>
                      <div className="flex items-center gap-2">
                        <input className="input flex-1 font-mono text-sm"
                          type="text"
                          placeholder={t('admin.accounts.opencodeGo.protocolRules.patternPlaceholder')}
                          data-testid={`opencode-go-protocol-pattern-${index}`}
                          value={row.pattern ?? ''}
                          onChange={($event: any) => { row.pattern = $event.target.value }} />
                        <Select className="w-44 shrink-0"
                          modelValue={row.protocol}
                          data-testid={`opencode-go-protocol-select-${index}`}
                          onUpdateModelValue={($event: any) => setPrimaryProtocol(row, $event as CnNativeApiProtocol)}
                          searchable={false}
                          options={protocolOptions.value.map(option => ({ value: option.value, label: t(`admin.accounts.cnProviders.apiProtocol.${option.labelKey}`) }))} />
                        <button className="rounded-lg p-2 text-red-500 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                          type="button"
                          aria-label={t('admin.accounts.opencodeGo.protocolRules.remove')}
                          onClick={($event: any) => removeRow(index)}><Icon name="trash" size="sm" /></button>
                      </div>
                      {protocolOptions.value.length > 1 ? <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs surface-muted"
                          title={t('admin.accounts.opencodeGo.protocolRules.alsoSupportsHint')}>
                          <span>{t('admin.accounts.opencodeGo.protocolRules.alsoSupports')}</span>
                          {vFor(protocolOptions.value.filter(item => item.value !== row.protocol), (option) => (<button className={cls("rounded-md border px-2 py-0.5 transition-colors surface-control", hasExtraProtocol(row, option.value)
                    ? 'border-primary-300 bg-primary-50/[0.15] text-primary-700 dark:border-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                    : 'border-[var(--surface-edge)] text-gray-500 hover:border-[var(--surface-edge)] dark:text-gray-400 dark:hover:border-dark-500')}
                              type="button"
                              aria-pressed={hasExtraProtocol(row, option.value)}
                              data-testid={`opencode-go-protocol-extra-${index}-${option.value}`}
                              onClick={($event: any) => toggleExtraProtocol(row, option.value)}
                              key={option.value}>{t(`admin.accounts.cnProviders.apiProtocol.${option.labelKey}`)}</button>))}
                        </div> : null}
                    </div>))}
                </div> : null}
              <div className="mb-2 flex items-center gap-2 rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-3 py-2 text-xs surface-muted"
                data-testid="opencode-go-protocol-fallback">
                <span className="flex-1 font-mono">*</span>
                <span>
                  {t(`admin.accounts.opencodeGo.protocolRules.${hasModelCatalog.value ? 'catalogFallback' : 'fallback'}`)}
                </span>
              </div>
              <button className="w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 transition-colors hover:border-gray-400 hover:text-gray-700 dark:hover:border-dark-400 dark:hover:text-gray-300 surface-control surface-muted"
                type="button"
                data-testid="opencode-go-protocol-add-rule"
                onClick={addRow}>{t('admin.accounts.opencodeGo.protocolRules.add')}</button>
            </div>
    </>
  )
}
