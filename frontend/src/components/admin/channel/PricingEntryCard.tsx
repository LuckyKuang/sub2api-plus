/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// Ported 1:1 from frontend/src/components/admin/channel/PricingEntryCard.vue
import type { ReactNode } from 'react'
import { useSetup, ref, computed, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import './PricingEntryCard.css'
import type { PricingFormEntry, IntervalFormEntry } from './types'
import {
  getPlatformTagClass,
  isValidPositiveMultiplier,
  referenceToPricingRule,
  validateReasoningEffortMultipliers,
} from './types'
import { REASONING_EFFORT_LEVELS, type ReasoningEffortLevel } from '@/constants/channel'
import type { BillingMode, ModelPricingReference, ModelPricingSource } from '@/api/admin/channels'
import channelsAPI from '@/api/admin/channels'
import { Icon } from '@/components/common/Icon'
import ModelTagInput from './ModelTagInput'
import { Select } from '@/components/common/Select'
import IntervalRow from './IntervalRow'
import TimePricingSection from './TimePricingSection'

interface Props {
  entry: PricingFormEntry
  platform?: string
  hideTokenIntervals?: boolean
  enableTimePricing?: boolean
  enableTierMultipliers?: boolean
  autoFillPricing?: boolean
  splitNewModels?: boolean
  children?: ReactNode
  sellingRates?: ReactNode

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PricingEntryCard(rawProps: Props) {
  const props = withDefaults(rawProps, {
  hideTokenIntervals: false,
  enableTimePricing: false,
  enableTierMultipliers: false,
  autoFillPricing: true,
  splitNewModels: true,
})
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    // Collapse state: entries with existing models default to collapsed
    const collapsed = ref(props.entry.models.length > 0)

    const billingModeOptions = computed(() => [
      { value: 'token', label: t('admin.channels.billingMode.token') },
      { value: 'per_request', label: t('admin.channels.billingMode.perRequest') },
      { value: 'image', label: t('admin.channels.billingMode.image') },
      { value: 'video', label: t('admin.channels.billingMode.video') }
    ])

    const billingModeLabel = computed(() => {
      const opt = billingModeOptions.value.find(o => o.value === props.entry.billing_mode)
      return opt ? opt.label : props.entry.billing_mode
    })

    const reasoningEffortMultiplierError = computed(() =>
      validateReasoningEffortMultipliers(props.entry.reasoning_effort_multipliers, t)
    )

    function updateReasoningEffortMultiplier(effort: ReasoningEffortLevel, value: string) {
      const multipliers = { ...props.entry.reasoning_effort_multipliers }
      if (value === '') delete multipliers[effort]
      else multipliers[effort] = value
      emit('update', {
        ...props.entry,
        reasoning_effort_multipliers: Object.keys(multipliers).length ? multipliers : null,
      })
    }

    function emitField(field: keyof PricingFormEntry, value: string) {
      emit('update', { ...props.entry, [field]: value === '' ? null : value })
    }

    function addInterval() {
      const intervals = [...(props.entry.intervals || [])]
      intervals.push({
        min_tokens: 0, max_tokens: null, tier_label: '',
        input_price: null, output_price: null, cache_write_price: null,
        cache_write_1h_price: null,
        cache_write_12h_price: null,
        cache_read_price: null, per_request_price: null,
        input_multiplier: null, output_multiplier: null,
        cache_write_multiplier: null, cache_read_multiplier: null,
        sort_order: intervals.length
      })
      emit('update', { ...props.entry, intervals })
    }

    function addMediaTier() {
      const intervals = [...(props.entry.intervals || [])]
      const labels = props.entry.billing_mode === 'video'
        ? ['480p', '720p', '1080p']
        : ['1K', '2K', '4K', '8K', 'HD']
      intervals.push({
        min_tokens: 0, max_tokens: null, tier_label: labels[intervals.length] || '',
        input_price: null, output_price: null, cache_write_price: null,
        cache_write_1h_price: null,
        cache_write_12h_price: null,
        cache_read_price: null, per_request_price: null,
        input_multiplier: null, output_multiplier: null,
        cache_write_multiplier: null, cache_read_multiplier: null,
        sort_order: intervals.length
      })
      emit('update', { ...props.entry, intervals })
    }

    function updateInterval(idx: number, updated: IntervalFormEntry) {
      const intervals = [...(props.entry.intervals || [])]
      intervals[idx] = updated
      emit('update', { ...props.entry, intervals })
    }

    function removeInterval(idx: number) {
      const intervals = [...(props.entry.intervals || [])]
      intervals.splice(idx, 1)
      emit('update', { ...props.entry, intervals })
    }

    // ── 参考价自动填充 ──────────────────────────────────────────

    /** 每条规则的查价请求序号：晚到的旧响应必须被丢弃，不能覆盖用户后续输入。 */
    const lookupRequestId = ref(0)

    type LookupStatus =
      | { state: 'idle' }
      | { state: 'loading' }
      | { state: 'priced'; source: ModelPricingSource; matchedModel: string }
      | { state: 'manual_required'; reasonCode: string }
      | { state: 'unsupported_unit'; reasonCode: string }
      | { state: 'error' }

    /**
     * 非 priced 的参考价状态收窄：调用方已排除 priced，这里把联合类型收敛成
     * 具体字面量，未知状态按 error 处理（宁可多重试一次，不静默显示成功）。
     */
    function nonPricedLookupStatus(reference: ModelPricingReference): LookupStatus {
      switch (reference.status) {
        case 'manual_required':
          return { state: 'manual_required', reasonCode: reference.reason_code }
        case 'unsupported_unit':
          return { state: 'unsupported_unit', reasonCode: reference.reason_code }
        default:
          return { state: 'error' }
      }
    }

    const lookupStatus = ref<LookupStatus>({ state: 'idle' })

    /** 用户是否已经填过任何价格。显式 0 视为「已填」，自动填充与补齐都不得覆盖。 */
    function hasAnyPricingValue(entry: PricingFormEntry): boolean {
      const fields: Array<keyof PricingFormEntry> = [
        'input_price', 'output_price', 'cache_write_price', 'cache_write_1h_price', 'cache_write_12h_price',
        'cache_read_price', 'image_input_price', 'image_output_price', 'per_request_price',
        'fast_multiplier', 'flex_multiplier',
      ]
      return fields.some(field => entry[field] !== null && entry[field] !== undefined && entry[field] !== '')
        || !!entry.reasoning_effort_multipliers
        || (entry.intervals || []).length > 0
    }

    async function onModelsUpdate(newModels: string[]) {
      const oldModels = props.entry.models
      const addedModels = newModels.filter(m => !oldModels.includes(m))

      // 目标模型列表：有新增时保留第一个新增（其余按既有策略拆分为独立规则）；
      // 仅删除时直接采用新列表（删除不再被丢弃，×/退格可移除误加的模型）。
      let nextModels: string[]
      if (addedModels.length > 0 && props.splitNewModels) {
        nextModels = [...oldModels, addedModels[0]]
        const splitModels = addedModels.slice(1)
        if (splitModels.length > 0) emit('split', splitModels)
      } else if (newModels.length !== oldModels.length || addedModels.length > 0) {
        nextModels = newModels
      } else {
        return
      }

      // 主模型切换判定：只有"原本已有主模型（oldModels 非空）且被移除/替换"才算切换。
      // 只有切换才需要把旧主模型自动填充的价格/区间/倍率一并清空——否则残留（尤其
      // fast/flex 倍率）会被 hasAnyPricingValue 当成"已填"，挡住新模型的重新查价。
      // 向"空规则"添加首个模型不算切换：那里的倍率是用户手填的配置，必须保留，auto-fill
      // 不得覆盖（见既有 keeps custom effort multipliers 契约测试）。
      const oldPrimary = (oldModels[0] ?? '').trim()
      const newPrimary = (nextModels[0] ?? '').trim()
      const primaryChanged = newPrimary !== oldPrimary
      // Group cards opt out of reference auto-fill: their explicitly shared prices
      // remain valid for the remaining models when the first tag is removed.
      const clearingStaleReference = props.autoFillPricing && primaryChanged && oldModels.length > 0
      const nextEntry: PricingFormEntry = { ...props.entry, models: nextModels }
      if (clearingStaleReference) {
        const target = nextEntry as unknown as Record<string, unknown>
        for (const f of [
          'input_price', 'output_price', 'cache_write_price', 'cache_write_1h_price', 'cache_write_12h_price',
          'cache_read_price', 'image_input_price', 'image_output_price', 'per_request_price',
          'fast_multiplier', 'flex_multiplier',
        ]) {
          target[f] = null
        }
        target.intervals = []
        target.reasoning_effort_multipliers = null
      }
      emit('update', nextEntry)

      // 仅在“新增模型”时触发参考价自动填充。
      const model = addedModels[0]?.trim()
      if (!model || !props.platform || !props.autoFillPricing) return
      // Appending to an existing rule must preserve explicitly empty prices.
      if (oldModels.length > 0 && !primaryChanged) return

      // 已有用户填写的价格/倍率时不覆盖（界面另有显式「补齐空字段」）。换模型时价格已
      // 在上面清空，这里自然放行、为新主模型重新查价；未换模型则维持既有保护。
      if (hasAnyPricingValue(nextEntry)) {
        lookupStatus.value = { state: 'idle' }
        return
      }

      const requestId = ++lookupRequestId.value
      lookupStatus.value = { state: 'loading' }
      try {
        const reference = await channelsAPI.getModelDefaultPricing(props.platform, model)
        if (requestId !== lookupRequestId.value) return

        if (reference.status !== 'priced' || !reference.pricing) {
          lookupStatus.value = nonPricedLookupStatus(reference)
          return
        }
        lookupStatus.value = {
          state: 'priced',
          source: reference.source,
          matchedModel: reference.matched_model,
        }
        const { entry } = referenceToPricingRule(reference)
        emit('update', { ...entry, models: nextModels })
      } catch {
        if (requestId !== lookupRequestId.value) return
        lookupStatus.value = { state: 'error' }
      }
    }

    /** 显式「补齐空字段」：只填回仍然为空的字段，已经填过（含 0）的不动。 */
    async function completeEmptyFields() {
      const model = props.entry.models[0]?.trim()
      if (!model || !props.platform) return
      const requestId = ++lookupRequestId.value
      lookupStatus.value = { state: 'loading' }
      try {
        const reference = await channelsAPI.getModelDefaultPricing(props.platform, model)
        if (requestId !== lookupRequestId.value) return
        if (reference.status !== 'priced' || !reference.pricing) {
          lookupStatus.value = nonPricedLookupStatus(reference)
          return
        }
        lookupStatus.value = {
          state: 'priced',
          source: reference.source,
          matchedModel: reference.matched_model,
        }
        const { entry } = referenceToPricingRule(reference)
        const current = props.entry
        const filled = { ...current } as PricingFormEntry
        const target = filled as unknown as Record<string, unknown>
        for (const field of ['input_price', 'output_price', 'cache_write_price', 'cache_write_1h_price', 'cache_write_12h_price',
          'cache_read_price', 'image_input_price', 'image_output_price', 'per_request_price',
          'fast_multiplier', 'flex_multiplier']) {
          if (target[field] === null || target[field] === undefined || target[field] === '') {
            target[field] = (entry as unknown as Record<string, unknown>)[field]
          }
        }
        if (!current.intervals?.length && entry.intervals.length) filled.intervals = entry.intervals
        if (!current.reasoning_effort_multipliers && entry.reasoning_effort_multipliers) {
          filled.reasoning_effort_multipliers = entry.reasoning_effort_multipliers
        }
        emit('update', filled)
      } catch {
        if (requestId !== lookupRequestId.value) return
        lookupStatus.value = { state: 'error' }
      }
    }

    const lookupMessage = computed(() => {
      switch (displayStatus.value.state) {
        case 'loading': return t('admin.channels.form.pricingLookupLoading')
        case 'priced': return ''
        case 'manual_required': return t('admin.channels.form.pricingLookupManualRequired')
        case 'unsupported_unit': return t('admin.channels.form.pricingLookupUnsupportedUnit')
        case 'error': return t('admin.channels.form.pricingLookupError')
        default: return ''
      }
    })

    // 展示用状态：本次会话的查价结果优先；没有进行中的查价时，回落到条目自带的
    // 参考价元数据——同步创建出来的 manual/unsupported 规则也必须把原因显示出来，
    // 不能静默摆一条空规则。运营者已经填过价（含显式 0）时提示让位。
    const displayStatus = computed<LookupStatus>(() => {
      if (lookupStatus.value.state !== 'idle') return lookupStatus.value
      const reference = props.entry.reference
      if (!reference) return { state: 'idle' }
      if (reference.status === 'priced') {
        return { state: 'priced', source: reference.source, matchedModel: reference.matched_model }
      }
      if (hasAnyPricingValue(props.entry)) return { state: 'idle' }
      return nonPricedLookupStatus(reference)
    })

    // 参考价来源说明：design 要求 UI 显示来源，proxy_reference 必须明示
    // 「非供应商公开价」。matched 与请求型号不同时一并展示，避免运营者
    // 以为价就是自己输入的那个型号的价。
    const lookupSourceMessage = computed(() => {
      const status = displayStatus.value
      if (status.state !== 'priced') return ''
      const sourceKey = {
        release_catalog: 'pricingLookupSourceCatalog',
        builtin_fallback: 'pricingLookupSourceFallback',
        proxy_reference: 'pricingLookupSourceProxy',
        none: 'pricingLookupSourceNone',
      }[status.source] ?? 'pricingLookupSourceNone'
      const source = t(`admin.channels.form.${sourceKey}`)
      const requested = props.entry.models[0]
      return status.matchedModel && status.matchedModel !== requested
        ? `${source}（${status.matchedModel}）`
        : source
    })

    return { t, emit, onModelsUpdate, completeEmptyFields, emitField, addInterval, updateInterval, removeInterval, addMediaTier, updateReasoningEffortMultiplier, collapsed, billingModeLabel, billingModeOptions, displayStatus, lookupMessage, lookupSourceMessage, reasoningEffortMultiplierError }
  }, props)
  const { t, emit, onModelsUpdate, completeEmptyFields, emitField, addInterval, updateInterval, removeInterval, addMediaTier, updateReasoningEffortMultiplier, collapsed, billingModeLabel, billingModeOptions, displayStatus, lookupMessage, lookupSourceMessage, reasoningEffortMultiplierError } = $s
  return (
    <>
      <div className={cls("rounded-lg border border-[var(--surface-edge)] surface-inset p-3", props.className)}>
              <div className="flex cursor-pointer select-none items-center gap-2"
                onClick={() => collapsed.value = !collapsed.value}>
                <Icon className="flex-shrink-0 text-gray-400 transition-transform duration-200"
                  name={collapsed.value ? 'chevronRight' : 'chevronDown'}
                  size="sm"
                  strokeWidth={2} />
                {collapsed.value ? <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                      {vFor(props.entry.models.slice(0, 3), (m, i) => (<span className={cls("inline-flex shrink-0 rounded px-1.5 py-0.5 text-xs", getPlatformTagClass(props.platform || ''))} key={i}>{m}</span>))}
                      {props.entry.models.length > 3 ? <span className="whitespace-nowrap text-xs surface-muted">{" +"}{props.entry.models.length - 3}</span> : null}
                      {props.entry.models.length === 0 ? <span className="text-xs italic surface-muted">{t('admin.channels.form.noModels')}</span> : null}
                    </div>
                    <span className="flex-shrink-0 rounded-md bg-primary-100/[0.15] px-2 py-0.5 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{billingModeLabel.value}</span>
                  </div> : <div className="flex-1 text-xs font-medium surface-muted">{t('admin.channels.form.pricingEntry')}</div>}
                <button className="flex-shrink-0 rounded p-1 hover:text-red-500 surface-control surface-muted"
                  type="button"
                  onClick={($event: any) => { $event.stopPropagation(); emit('remove') }}><Icon name="trash" size="sm" /></button>
              </div>
              <div className={cls("collapsible-content", { 'collapsible-content--collapsed': collapsed.value })}>
                <div className="collapsible-inner">
                  <div className="mt-3 flex items-start gap-2">
                    <div className="flex-1">
                      <label className="text-xs font-medium surface-muted">{t('admin.channels.form.models')}{" "}<span className="text-red-500">*</span></label>
                      <ModelTagInput className="mt-1"
                        models={props.entry.models}
                        platform={props.platform}
                        onUpdateModels={($event: any) => onModelsUpdate($event)}
                        placeholder={t('admin.channels.form.modelsPlaceholder')} />
                    </div>
                    <div className="w-40">
                      <label className="text-xs font-medium surface-muted">{t('admin.channels.form.billingMode')}</label>
                      <Select className="mt-1"
                        value={props.entry.billing_mode}
                        onChange={($event: any) => emit('update', {
                      ...props.entry,
                      billing_mode: $event as BillingMode,
                      intervals: [],
                      time_pricing: { ...props.entry.time_pricing, periods: [] },
                    })}
                        options={billingModeOptions.value} />
                    </div>
                  </div>
                  {props.sellingRates ?? props.children}
                  {displayStatus.value.state !== 'idle' && displayStatus.value.state !== 'priced' ? <div className={cls("mt-2 flex flex-wrap items-center gap-2 rounded border border-dashed px-2 py-1.5 text-xs", displayStatus.value.state === 'loading'
                  ? 'border-[var(--surface-edge)] text-gray-500 dark:text-gray-400'
                  : 'border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300')}
                      data-testid="pricing-lookup-status">
                      <span>{lookupMessage.value}</span>
                      <button className="text-primary-600 underline hover:text-primary-700 surface-control"
                        type="button"
                        data-testid="pricing-lookup-retry"
                        onClick={() => completeEmptyFields()}>{t('admin.channels.form.pricingLookupRetry')}</button>
                    </div> : null}
                  {lookupSourceMessage.value ? <div className="mt-1 text-xs surface-muted" data-testid="pricing-lookup-source">{lookupSourceMessage.value}</div> : null}
                  {props.entry.billing_mode === 'token' ? <div>
                      <label className="mt-3 block text-xs font-medium surface-muted">
                        {t('admin.channels.form.defaultPrices')}
                        {" "}
                        <span className="ml-1 font-normal surface-muted">$/MTok</span>
                      </label>
                      <div className="pricing-default-grid mt-1 grid gap-2">
                        <div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.inputPrice')}</label>
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.input_price ?? ''}
                            onInput={($event: any) => emitField('input_price', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.pricePlaceholder')} />
                        </div>
                        <div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.outputPrice')}</label>
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.output_price ?? ''}
                            onInput={($event: any) => emitField('output_price', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.pricePlaceholder')} />
                        </div>
                        <div>
                          <label className="text-xs surface-muted">
                            {t(props.platform === 'openai' ? 'admin.channels.form.cacheWrite30mPrice' : 'admin.channels.form.cacheWrite5mPrice')}
                          </label>
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.cache_write_price ?? ''}
                            onInput={($event: any) => emitField('cache_write_price', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.pricePlaceholder')} />
                        </div>
                        {props.platform !== 'openai' ? <div>
                            <label className="text-xs surface-muted">{t('admin.channels.form.cacheWrite1hPrice')}</label>
                            <input className="input mt-0.5 text-sm"
                              value={props.entry.cache_write_1h_price ?? ''}
                              onInput={($event: any) => emitField('cache_write_1h_price', ($event.target as HTMLInputElement).value)}
                              type="number"
                              step="any"
                              min="0"
                              placeholder={t('admin.channels.form.pricePlaceholder')} />
                          </div> : null}
                        {props.platform === 'openai' ? <div>
                            <label className="text-xs surface-muted" title={t('admin.channels.form.cacheWrite12hHint')}>{t('admin.channels.form.cacheWrite12hPrice')}</label>
                            <input className="input mt-0.5 text-sm"
                              value={props.entry.cache_write_12h_price ?? ''}
                              onInput={($event: any) => emitField('cache_write_12h_price', ($event.target as HTMLInputElement).value)}
                              type="number"
                              step="any"
                              min="0"
                              placeholder={t('admin.channels.form.pricePlaceholder')} />
                          </div> : null}
                        <div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.cacheReadPrice')}</label>
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.cache_read_price ?? ''}
                            onInput={($event: any) => emitField('cache_read_price', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.pricePlaceholder')} />
                        </div>
                        <div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.imageInputPrice')}</label>
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.image_input_price ?? ''}
                            onInput={($event: any) => emitField('image_input_price', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.pricePlaceholder')} />
                        </div>
                        <div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.imageTokenPrice')}</label>
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.image_output_price ?? ''}
                            onInput={($event: any) => emitField('image_output_price', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.pricePlaceholder')} />
                        </div>
                      </div>
                      {props.enableTierMultipliers ? <div className="mt-3 grid max-w-md grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          <div>
                            <label className="text-xs surface-muted">{t('admin.channels.form.fastMultiplier')}</label>
                            <input className="input mt-0.5 text-sm"
                              value={props.entry.fast_multiplier ?? ''}
                              onInput={($event: any) => emitField('fast_multiplier', ($event.target as HTMLInputElement).value)}
                              type="number"
                              step="any"
                              min="0.000001"
                              placeholder={t('admin.channels.form.multiplierPlaceholder')} />
                          </div>
                          <div>
                            <label className="text-xs surface-muted">{t('admin.channels.form.flexMultiplier')}</label>
                            <input className="input mt-0.5 text-sm"
                              value={props.entry.flex_multiplier ?? ''}
                              onInput={($event: any) => emitField('flex_multiplier', ($event.target as HTMLInputElement).value)}
                              type="number"
                              step="any"
                              min="0.000001"
                              placeholder={t('admin.channels.form.multiplierPlaceholder')} />
                          </div>
                          {props.platform === 'openai' ? <div>
                              <label className="text-xs surface-muted">{t('admin.channels.form.ultrafastMultiplier')}</label>
                              <input className="input mt-0.5 text-sm"
                                value={props.entry.ultrafast_multiplier ?? ''}
                                onInput={($event: any) => emitField('ultrafast_multiplier', ($event.target as HTMLInputElement).value)}
                                type="number"
                                step="any"
                                min="0.000001"
                                placeholder={t('admin.channels.form.multiplierPlaceholder')} />
                            </div> : null}
                        </div> : null}
                      {!props.hideTokenIntervals ? <div className="mt-3">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-medium surface-muted">
                              {t('admin.channels.form.intervals')}
                              {" "}
                              <span className="ml-1 font-normal surface-muted">(min, max]</span>
                            </label>
                            <button className="text-xs text-primary-600 hover:text-primary-700 surface-control" type="button" onClick={addInterval}>{" + "}{t('admin.channels.form.addInterval')}</button>
                          </div>
                          {props.entry.intervals && props.entry.intervals.length > 0 ? <div className="mt-2 space-y-2">
                              {vFor(props.entry.intervals, (iv, idx) => (<IntervalRow interval={iv}
                                  platform={props.platform}
                                  mode={props.entry.billing_mode}
                                  enableMultipliers={props.enableTierMultipliers}
                                  onUpdate={($event: any) => updateInterval(idx, $event)}
                                  onRemove={() => removeInterval(idx)}
                                  key={idx} />))}
                            </div> : null}
                        </div> : null}
                      {props.enableTimePricing ? <TimePricingSection modelValue={props.entry.time_pricing}
                          onUpdateModelValue={($event: any) => emit('update', { ...props.entry, time_pricing: $event })} /> : null}
                    </div> : props.entry.billing_mode === 'per_request' ? <div>
                      <label className="mt-3 block text-xs font-medium surface-muted">
                        {t('admin.channels.form.defaultPerRequestPrice')}
                        {" "}
                        <span className="ml-1 font-normal surface-muted">$</span>
                      </label>
                      <div className="mt-1 w-48">
                        <input className="input text-sm"
                          value={props.entry.per_request_price ?? ''}
                          onInput={($event: any) => emitField('per_request_price', ($event.target as HTMLInputElement).value)}
                          type="number"
                          step="any"
                          min="0"
                          placeholder={t('admin.channels.form.pricePlaceholder')} />
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <label className="text-xs font-medium surface-muted">{t('admin.channels.form.requestTiers')}</label>
                        <button className="text-xs text-primary-600 hover:text-primary-700 surface-control" type="button" onClick={addInterval}>{" + "}{t('admin.channels.form.addTier')}</button>
                      </div>
                      {props.entry.intervals && props.entry.intervals.length > 0 ? <div className="mt-2 space-y-2">
                          {vFor(props.entry.intervals, (iv, idx) => (<IntervalRow interval={iv}
                              mode={props.entry.billing_mode}
                              onUpdate={($event: any) => updateInterval(idx, $event)}
                              onRemove={() => removeInterval(idx)}
                              key={idx} />))}
                        </div> : <div className="mt-2 rounded border border-dashed border-[var(--surface-edge)] p-3 text-center text-xs surface-muted">{t('admin.channels.form.noTiersYet')}</div>}
                    </div> : props.entry.billing_mode === 'image' || props.entry.billing_mode === 'video' ? <div>
                      <label className="mt-3 block text-xs font-medium surface-muted">
                        {props.entry.billing_mode === 'video' ? t('admin.channels.form.defaultVideoPrice') : t('admin.channels.form.defaultImagePrice')}
                        {" "}
                        <span className="ml-1 font-normal surface-muted">$</span>
                      </label>
                      <div className="mt-1 w-48">
                        <input className="input text-sm"
                          value={props.entry.per_request_price ?? ''}
                          onInput={($event: any) => emitField('per_request_price', ($event.target as HTMLInputElement).value)}
                          type="number"
                          step="any"
                          min="0"
                          placeholder={t('admin.channels.form.pricePlaceholder')} />
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <label className="text-xs font-medium surface-muted">
                          {props.entry.billing_mode === 'video' ? t('admin.channels.form.videoTiers') : t('admin.channels.form.imageTiers')}
                        </label>
                        <button className="text-xs text-primary-600 hover:text-primary-700 surface-control" type="button" onClick={addMediaTier}>{" + "}{t('admin.channels.form.addTier')}</button>
                      </div>
                      {props.entry.intervals && props.entry.intervals.length > 0 ? <div className="mt-2 space-y-2">
                          {vFor(props.entry.intervals, (iv, idx) => (<IntervalRow interval={iv}
                              mode={props.entry.billing_mode}
                              onUpdate={($event: any) => updateInterval(idx, $event)}
                              onRemove={() => removeInterval(idx)}
                              key={idx} />))}
                        </div> : null}
                    </div> : null}
                  <div className="mt-3 border-t border-[var(--surface-edge)] pt-3" data-testid="reasoning-effort-multipliers">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium surface-muted">{t('admin.channels.form.reasoningEffortMultipliers')}</label>
                      {Object.keys(props.entry.reasoning_effort_multipliers || {}).length ? <button className="text-xs hover:text-red-500 surface-control surface-muted"
                          type="button"
                          onClick={() => emit('update', { ...props.entry, reasoning_effort_multipliers: null })}>{t('admin.channels.form.clearReasoningEffortMultipliers')}</button> : null}
                    </div>
                    <p className="mt-1 text-xs surface-muted">{t('admin.channels.form.reasoningEffortMultipliersHint')}</p>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                      {vFor(REASONING_EFFORT_LEVELS, (effort) => (<label className="text-xs surface-muted" key={effort}>
                          {effort}
                          {" "}
                          <input className="input mt-0.5 text-sm"
                            value={props.entry.reasoning_effort_multipliers?.[effort]}
                            aria-label={t('admin.channels.form.reasoningEffortMultiplierLabel', { effort })}
                            aria-invalid={!isValidPositiveMultiplier(props.entry.reasoning_effort_multipliers?.[effort])}
                            data-reasoning-effort={effort}
                            onInput={($event: any) => updateReasoningEffortMultiplier(effort, ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder={t('admin.channels.form.reasoningEffortMultiplierDefault')} />
                        </label>))}
                    </div>
                    {reasoningEffortMultiplierError.value ? <p className="mt-1 text-xs text-red-500" role="alert">{reasoningEffortMultiplierError.value}</p> : null}
                  </div>
                </div>
              </div>
            </div>
    </>
  )
}
