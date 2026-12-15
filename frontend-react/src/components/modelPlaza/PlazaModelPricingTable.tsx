/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/modelPlaza/PlazaModelPricingTable.vue
import { useSetup, computed, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { platformAccentColor, platformBadgeLightClass, platformLabel } from '@/utils/platformColors'
import { BILLING_MODE_TOKEN, BILLING_MODE_IMAGE, BILLING_MODE_VIDEO } from '@/constants/channel'
import type { PlazaModel, PlazaTimePricingPeriod } from '@/api/modelPlaza'
import {
  billingMode, formatTimeWindow, hasCachePrices, hasTierCachePricing, modelRate, officialIntervals, periodRate as applyPeriodRate,
  reasoningEffortMultipliers, requestIntervals, requestPrice, tierLabel, tokenIntervals,
  timePricing, tokenPrice, usesIndependentMediaRate, priceUnit
} from './pricing'
import { Icon } from '@/components/common/Icon'
import './PlazaModelPricingTable.css'

interface PlazaRow {
  model: PlazaModel
  period: PlazaTimePricingPeriod | null
  key: string
}

interface Props {
  models: PlazaModel[]
  /** 分组平台;实付分区底色随平台着色,未知平台回退品牌青。 */
  platform?: string
  /** 分组默认倍率。 */
  rateMultiplier: number
  /** 用户专属倍率;与默认不同,实付价按此计算并划线展示原倍率。 */
  userRateMultiplier?: number | null
  /** 生图独立倍率:true 时图片计费模型的实付倍率取 imageRateMultiplier,不取分组/专属倍率。 */
  imageRateIndependent?: boolean
  imageRateMultiplier?: number | null
  /** 视频独立倍率开启时，覆盖分组/用户专属倍率，与后端视频计费保持一致。 */
  videoRateIndependent?: boolean
  videoRateMultiplier?: number | null
  /**
   * 高峰窗口描述(含倍率与服务器时区标注),空串/缺省 = 分组未启用高峰。
   * 表格所有价格均为不含高峰因子的口径,该窗口仅用于分时时段行的 tooltip 披露:
   * 与高峰重叠的部分实付还会再乘高峰倍率。
   */
  peakWindow?: string
  peakRateMultiplier?: number | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlazaModelPricingTable(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()

    /** 实付分区只从平台拿一个主色,浅底/标题/下划线全部由 scoped CSS 用 color-mix 派生。 */
    const accentStyle = computed(() => ({ '--plaza-accent': platformAccentColor(props.platform ?? '') }))

    /**
     * 展示顺序:
     * 1. token 计费的排在前,按图/按次计费的沉到末尾——它们的官方 token 价与实付的按张/按次价不同量纲,混排无意义;
     * 2. 组内按官方输出价从高到低,无官方价的排最后;
     * 3. 同价按名称降序(新版本号在前,如 gpt-5.6 先于 gpt-5.5)。
     */
    const sortedModels = computed(() => {
      return [...props.models].sort((a, b) => {
        const ta = billingMode(a) === BILLING_MODE_TOKEN
        const tb = billingMode(b) === BILLING_MODE_TOKEN
        if (ta !== tb) return ta ? -1 : 1
        const pa = a.official_pricing?.output_price ?? null
        const pb = b.official_pricing?.output_price ?? null
        if (pa != null && pb != null && pa !== pb) return pb - pa
        if (pa != null && pb == null) return -1
        if (pa == null && pb != null) return 1
        return b.name.localeCompare(a.name)
      })
    })

    const effectiveRate = computed(() => props.userRateMultiplier ?? props.rateMultiplier)
    const hasCustomRate = computed(
      () => props.userRateMultiplier != null && props.userRateMultiplier !== props.rateMultiplier
    )

    function billingModeLabel(m: PlazaModel): string {
      switch (billingMode(m)) {
        case BILLING_MODE_IMAGE: return t('modelPlaza.table.perImage')
        case BILLING_MODE_VIDEO: return t('modelPlaza.table.perSecond')
        default: return t('modelPlaza.table.perRequest')
      }
    }

    /** 表格行:每个模型一行标准价;配置了分时倍率的模型再按时段各加一行。 */

    const rowGroups = computed(() =>
      sortedModels.value.map((m) => {
        const base: PlazaRow = { model: m, period: null, key: `${m.platform}:${m.name}` }
        const periodRows = timePeriods(m).map<PlazaRow>((p, idx) => ({
          model: m,
          period: p,
          key: `${m.platform}:${m.name}:${idx}`
        }))
        return { key: base.key, rows: [base, ...periodRows] }
      })
    )

    function recordEdges(index: number, count: number, side?: 'left' | 'right'): string {
      const top = index === 0
      const bottom = index === count - 1
      return [
        top && 't', bottom && 'b',
        side === 'left' && 'l', side === 'right' && 'r',
        top && side === 'left' && 'tl', top && side === 'right' && 'tr',
        bottom && side === 'left' && 'bl', bottom && side === 'right' && 'br'
      ].filter(Boolean).join(' ')
    }

    /** 时段行的生效倍率 = 生效倍率 × 时段倍率(去掉浮点噪声)。 */
    function periodRate(period: PlazaTimePricingPeriod): number {
      return applyPeriodRate(effectiveRate.value, period)
    }

    /** 实付价 = 渠道单价 × 生效倍率(时段行再乘时段倍率),按 $/1M token 展示。 */
    function paidPerMillion(value: number | null | undefined, period: PlazaTimePricingPeriod | null = null): string {
      return tokenPrice(value, period ? periodRate(period) : effectiveRate.value)
    }

    function paidRequestPrice(m: PlazaModel, value: number | null | undefined): string {
      return requestPrice(value, modelRate(m, props))
    }

    /** 分时倍率时段(后端只给出倍率 ≠ 1 的时段,已升序)。 */
    function timePeriods(m: PlazaModel): PlazaTimePricingPeriod[] {
      return timePricing(m)?.periods ?? []
    }

    /**
     * 时段行 tooltip:仅工作日生效的配置换用带周末回落说明的文案;
     * 分组启用高峰倍率时追加披露——本行价格不含高峰因子,与高峰窗口重叠的部分实付再乘高峰倍率。
     */
    function timePricingRowHint(m: PlazaModel): string {
      const key = m.time_pricing?.weekdays_only
        ? 'modelPlaza.table.timePricingRowHintWeekdays'
        : 'modelPlaza.table.timePricingRowHint'
      let hint = t(key, { timezone: m.time_pricing?.timezone })
      if (props.peakWindow) {
        hint += t('modelPlaza.table.timePricingRowHintPeak', {
          window: props.peakWindow,
          multiplier: props.peakRateMultiplier ?? 1
        })
      }
      return hint
    }

    /** 档位说明:整单按档计价,或(平台旧规则)仅超出部分按档计价。 */
    function tierHint(m: PlazaModel): string {
      return m.long_context_basis === 'marginal'
        ? t('modelPlaza.table.tierHintMarginal')
        : t('modelPlaza.table.tierHint')
    }


    return { t, recordEdges, emit, copyToClipboard, timePricingRowHint, billingModeLabel, tierHint, paidPerMillion, paidRequestPrice, periodRate, accentStyle, rowGroups, effectiveRate, hasCustomRate }
  }, props)
  const { t, recordEdges, emit, copyToClipboard, timePricingRowHint, billingModeLabel, tierHint, paidPerMillion, paidRequestPrice, periodRate, accentStyle, rowGroups, effectiveRate, hasCustomRate } = $s
  return (
    <>
      <div className={cls("record-table-scroll table-container plaza-pricing-table overflow-x-auto", props.className)}
              style={sty(accentStyle.value)}>
              <table className="record-table w-full min-w-[1000px] table-auto border-collapse text-sm tabular-nums">
                <colgroup>
                  <col className="w-[25%]" />
                  <col className="w-[11%]" />
                  <col className="w-[9%]" />
                  <col className="w-[14%]" />
                  <col className="w-[11%]" />
                  <col className="w-[8%]" />
                  <col className="w-[14%]" />
                  <col className="w-[8%]" />
                </colgroup>
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider surface-muted">
                    <th className="border-r border-[var(--surface-edge)] py-2.5 pl-5 pr-4 text-left align-middle"
                      rowSpan="2"
                      data-header-edge-bottom>{t('modelPlaza.table.model')}</th>
                    <th className="pt-2 text-center" colSpan="3">
                      <div className="pz-title pb-2 font-semibold">
                        {t('modelPlaza.table.paidPrice')}
                        {" "}
                        <span className="pz-unit ml-1 normal-case font-normal">{t('modelPlaza.table.unitPerMillion')}</span>
                      </div>
                    </th>
                    <th className="border-l border-[var(--surface-edge)] pt-2 text-center" colSpan="3">
                      <div className="pb-2 surface-muted">
                        {t('modelPlaza.table.officialPrice')}
                        {" "}
                        <span className="ml-1 normal-case font-normal surface-muted">{t('modelPlaza.table.unitPerMillion')}</span>
                      </div>
                    </th>
                    <th className="border-l border-[var(--surface-edge)] py-2.5 pl-3 pr-5 text-right align-middle"
                      rowSpan="2"
                      data-header-edge-bottom>{t('modelPlaza.table.rate')}</th>
                  </tr>
                  <tr className="border-b border-[var(--surface-edge)] text-left text-[11px] font-medium uppercase leading-4 tracking-wide surface-muted">
                    <th className="px-3 py-2 font-medium">{t('modelPlaza.table.input')}</th>
                    <th className="px-3 py-2 font-medium">{t('modelPlaza.table.output')}</th>
                    <th className="px-3 py-2 font-medium">{t('modelPlaza.table.cache')}</th>
                    <th className="border-l border-[var(--surface-edge)] px-3 py-2 font-medium">{t('modelPlaza.table.input')}</th>
                    <th className="px-3 py-2 font-medium">{t('modelPlaza.table.output')}</th>
                    <th className="px-3 py-2 font-medium">{t('modelPlaza.table.cache')}</th>
                  </tr>
                </thead>
                {vFor(rowGroups.value, (group) => (<tbody className="record-group" key={group.key}>
                    {vFor(group.rows, ({ model: m, period, key }, rowIndex) => (<tr className="transition-colors" key={key}>
                        <td className="py-2.5 pl-5 pr-4 align-middle" data-record-edges={recordEdges(rowIndex, group.rows.length, 'left')}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex min-w-0 items-center gap-1">
                              <button className="min-w-0 break-all text-left font-medium text-gray-900 hover:underline focus-visible:underline dark:text-white"
                                type="button"
                                onClick={($event: any) => emit('open', m)}>{m.name}</button>
                              <button className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 transition-colors hover:bg-gray-100 hover:text-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-dark-300 dark:hover:bg-dark-700 dark:hover:text-primary-400"
                                type="button"
                                title={t('modelPlaza.table.copyModelId', { model: m.name })}
                                aria-label={t('modelPlaza.table.copyModelId', { model: m.name })}
                                onClick={($event: any) => copyToClipboard(m.name)}><Icon name="copy" size="sm" aria-hidden="true" /></button>
                            </span>
                            {period ? <span className="inline-flex items-center whitespace-nowrap rounded-md surface-inset px-1 py-0.5 font-mono text-[10px] font-medium surface-muted"
                                title={timePricingRowHint(m)}>
                                {m.time_pricing?.weekdays_only ? <span className="mr-1 font-sans">{t('modelPlaza.table.timePricingWeekdays')}</span> : null}
                                {formatTimeWindow(period)}
                              </span> : null}
                            {props.platform && m.platform !== props.platform ? <span className={cls([
                        'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium',
                        platformBadgeLightClass(m.platform)
                      ])}>{platformLabel(m.platform)}</span> : null}
                            {billingMode(m) !== BILLING_MODE_TOKEN ? <span className="rounded-md surface-inset px-1.5 py-0.5 text-[10px] font-medium surface-muted">{billingModeLabel(m)}</span> : null}
                            {m.long_context_basis === 'marginal' ? <span className="rounded-md surface-inset px-1.5 py-0.5 text-[10px] font-medium surface-muted"
                                title={t('modelPlaza.table.tierHintMarginal')}>{t('modelPlaza.table.marginalBadge')}</span> : null}
                            {vFor(reasoningEffortMultipliers(m), ([effort, multiplier]) => (<span className="rounded-md bg-amber-50/[0.15] px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                                title={t('modelPlaza.table.reasoningMultiplierHint', { effort, multiplier })}
                                data-reasoning-effort={effort}
                                key={effort}>{t('modelPlaza.table.reasoningMultiplierBadge', { effort, multiplier })}</span>))}
                          </div>
                        </td>
                        {billingMode(m) === BILLING_MODE_TOKEN ? <Fragment><td className="px-3 py-2.5 align-middle font-mono font-semibold text-gray-900 dark:text-gray-50"
                              data-record-edges={recordEdges(rowIndex, group.rows.length)}>
                              {tokenIntervals(m).length ? <Fragment>{vFor(tokenIntervals(m), (iv, idx) => (<div className="whitespace-nowrap text-xs leading-5" key={idx}>
                                      <span className="mr-1 font-sans font-normal surface-muted" title={tierHint(m)}>{tierLabel(iv)}</span>
                                      {" "}
                                      {paidPerMillion(iv.input_price, period)}
                                    </div>))}</Fragment> : <Fragment>{paidPerMillion(m.pricing?.input_price, period)}</Fragment>}
                            </td><td className="px-3 py-2.5 align-middle font-mono font-semibold text-gray-900 dark:text-gray-50"
                              data-record-edges={recordEdges(rowIndex, group.rows.length)}>
                              {tokenIntervals(m).length ? <Fragment>{vFor(tokenIntervals(m), (iv, idx) => (<div className="whitespace-nowrap text-xs leading-5" title={tierHint(m)} key={idx}>{paidPerMillion(iv.output_price, period)}</div>))}</Fragment> : <Fragment>{paidPerMillion(m.pricing?.output_price, period)}</Fragment>}
                            </td><td className="px-3 py-2.5 align-middle" data-record-edges={recordEdges(rowIndex, group.rows.length)}>
                              {hasTierCachePricing(tokenIntervals(m)) ? <Fragment>{vFor(tokenIntervals(m), (iv, idx) => (<div className="whitespace-nowrap font-mono text-xs leading-5 text-gray-800 dark:text-gray-200" title={tierHint(m)} key={idx}>
                                      {iv.cache_write_price != null || iv.cache_write_1h_price != null || iv.cache_write_12h_price != null || iv.cache_read_price != null ? <Fragment><span className="font-sans font-normal surface-muted">{t('modelPlaza.table.cacheWriteShort')}</span>{" "}{paidPerMillion(iv.cache_write_price, period)}{" "}{iv.cache_write_1h_price != null ? <Fragment><span className="font-sans font-normal surface-muted">{" (1h "}</span>{paidPerMillion(iv.cache_write_1h_price, period)}<span className="font-sans font-normal surface-muted">)</span></Fragment> : null}{iv.cache_write_12h_price != null ? <Fragment><span className="font-sans font-normal surface-muted">{" (12h "}</span>{paidPerMillion(iv.cache_write_12h_price, period)}<span className="font-sans font-normal surface-muted">)</span></Fragment> : null}<span className="ml-1 font-sans font-normal surface-muted">{t('modelPlaza.table.cacheReadShort')}</span>{" "}{paidPerMillion(iv.cache_read_price, period)}</Fragment> : <span className="surface-muted">-</span>}
                                    </div>))}</Fragment> : hasCachePrices(m.pricing) ? <div className="space-y-0.5 font-mono text-xs text-gray-800 dark:text-gray-200">
                                  <div>
                                    <span className="mr-1 font-sans font-normal surface-muted">{t('modelPlaza.table.cacheWrite')}</span>
                                    {" "}
                                    {paidPerMillion(m.pricing?.cache_write_price, period)}
                                    {m.pricing?.cache_write_1h_price != null ? <Fragment><span className="font-sans font-normal surface-muted">{" (1h "}</span>{paidPerMillion(m.pricing.cache_write_1h_price, period)}<span className="font-sans font-normal surface-muted">)</span></Fragment> : null}
                                    {m.pricing?.cache_write_12h_price != null ? <Fragment><span className="font-sans font-normal surface-muted">{" (12h "}</span>{paidPerMillion(m.pricing.cache_write_12h_price, period)}<span className="font-sans font-normal surface-muted">)</span></Fragment> : null}
                                  </div>
                                  <div>
                                    <span className="mr-1 font-sans font-normal surface-muted">{t('modelPlaza.table.cacheRead')}</span>
                                    {" "}
                                    {paidPerMillion(m.pricing?.cache_read_price, period)}
                                  </div>
                                </div> : <span className="surface-muted">-</span>}
                            </td></Fragment> : <td className="px-3 py-2.5 align-middle" data-record-edges={recordEdges(rowIndex, group.rows.length)} colSpan="3">
                              {requestIntervals(m).length ? <div className="flex flex-wrap items-center gap-1.5">
                                  {vFor(requestIntervals(m), (iv, idx) => (<span className="inline-flex items-center gap-1 rounded-md surface-inset px-2 py-0.5 font-mono text-xs text-gray-800 dark:text-gray-200"
                                      key={idx}>
                                      <span className="font-sans surface-muted">{tierLabel(iv)}</span>
                                      {" "}
                                      {paidRequestPrice(m, iv.per_request_price)}
                                      <span className="font-sans surface-muted">{t(priceUnit(m))}</span>
                                    </span>))}
                                </div> : m.pricing?.per_request_price != null ? <Fragment><span className="font-mono font-semibold text-gray-900 dark:text-gray-50">{paidRequestPrice(m, m.pricing.per_request_price)}</span><span className="ml-1 text-xs surface-muted">{t(priceUnit(m))}</span></Fragment> : <span className="surface-muted">-</span>}
                            </td>}
                        <td className="px-3 py-2.5 align-middle font-mono text-xs surface-muted"
                          data-record-edges={recordEdges(rowIndex, group.rows.length)}>
                          {officialIntervals(m).length ? <Fragment>{vFor(officialIntervals(m), (iv, idx) => (<div className="whitespace-nowrap leading-5" key={idx}>
                                  <span className="mr-1 font-sans surface-muted" title={t('modelPlaza.table.tierHint')}>{tierLabel(iv)}</span>
                                  {" "}
                                  {tokenPrice(iv.input_price)}
                                </div>))}</Fragment> : <Fragment>{tokenPrice(m.official_pricing?.input_price)}</Fragment>}
                        </td>
                        <td className="px-3 py-2.5 align-middle font-mono text-xs surface-muted"
                          data-record-edges={recordEdges(rowIndex, group.rows.length)}>
                          {officialIntervals(m).length ? <Fragment>{vFor(officialIntervals(m), (iv, idx) => (<div className="whitespace-nowrap leading-5" title={t('modelPlaza.table.tierHint')} key={idx}>{tokenPrice(iv.output_price)}</div>))}</Fragment> : <Fragment>{tokenPrice(m.official_pricing?.output_price)}</Fragment>}
                        </td>
                        <td className="px-3 py-2.5 align-middle" data-record-edges={recordEdges(rowIndex, group.rows.length)}>
                          {hasTierCachePricing(officialIntervals(m)) ? <Fragment>{vFor(officialIntervals(m), (iv, idx) => (<div className="whitespace-nowrap font-mono text-xs leading-5 surface-muted" title={t('modelPlaza.table.tierHint')} key={idx}>
                                  {iv.cache_write_price != null || iv.cache_write_1h_price != null || iv.cache_write_12h_price != null || iv.cache_read_price != null ? <Fragment><span className="font-sans surface-muted">{t('modelPlaza.table.cacheWriteShort')}</span>{" "}{tokenPrice(iv.cache_write_price)}{" "}{iv.cache_write_1h_price != null ? <Fragment><span className="font-sans surface-muted">{" (1h "}</span>{tokenPrice(iv.cache_write_1h_price)}<span className="font-sans surface-muted">)</span></Fragment> : null}{iv.cache_write_12h_price != null ? <Fragment><span className="font-sans surface-muted">{" (12h "}</span>{tokenPrice(iv.cache_write_12h_price)}<span className="font-sans surface-muted">)</span></Fragment> : null}<span className="ml-1 font-sans surface-muted">{t('modelPlaza.table.cacheReadShort')}</span>{" "}{tokenPrice(iv.cache_read_price)}</Fragment> : <span className="surface-muted">-</span>}
                                </div>))}</Fragment> : m.official_pricing && hasCachePrices(m.official_pricing) ? <div className="space-y-0.5 font-mono text-xs surface-muted">
                              <div>
                                <span className="mr-1 font-sans font-normal surface-muted">{t('modelPlaza.table.cacheWrite')}</span>
                                {" "}
                                {tokenPrice(m.official_pricing.cache_write_price)}
                                {m.official_pricing.cache_write_1h_price != null ? <Fragment><span className="font-sans surface-muted">{" (1h "}</span>{tokenPrice(m.official_pricing.cache_write_1h_price)}<span className="font-sans surface-muted">)</span></Fragment> : null}
                                {m.official_pricing.cache_write_12h_price != null ? <Fragment><span className="font-sans surface-muted">{" (12h "}</span>{tokenPrice(m.official_pricing.cache_write_12h_price)}<span className="font-sans surface-muted">)</span></Fragment> : null}
                              </div>
                              <div>
                                <span className="mr-1 font-sans font-normal surface-muted">{t('modelPlaza.table.cacheRead')}</span>
                                {" "}
                                {tokenPrice(m.official_pricing.cache_read_price)}
                              </div>
                            </div> : <span className="surface-muted">-</span>}
                        </td>
                        <td className="py-2.5 pl-3 pr-5 text-right align-middle font-mono text-xs"
                          data-record-edges={recordEdges(rowIndex, group.rows.length, 'right')}>
                          {period ? <span className="font-bold text-primary-600 dark:text-primary-400"
                              title={t('modelPlaza.table.timePricingRateHint', { rate: effectiveRate.value, multiplier: period.multiplier })}>{periodRate(period)}x</span> : usesIndependentMediaRate(m, props) ? <span className="font-bold surface-muted">{modelRate(m, props)}x</span> : hasCustomRate.value ? <Fragment><span className="mr-1 line-through surface-muted">{props.rateMultiplier}x</span><span className="font-bold text-primary-600 dark:text-primary-400">{effectiveRate.value}x</span></Fragment> : <span className="font-bold surface-muted">{effectiveRate.value}x</span>}
                        </td>
                      </tr>))}
                  </tbody>))}
              </table>
            </div>
    </>
  )
}
