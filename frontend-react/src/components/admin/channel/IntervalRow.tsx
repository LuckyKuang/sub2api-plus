/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// Ported 1:1 from frontend/src/components/admin/channel/IntervalRow.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import './IntervalRow.css'
import { Fragment } from 'react'
import type { IntervalFormEntry } from './types'
import type { BillingMode } from '@/api/admin/channels'
import { Icon } from '@/components/common/Icon'

interface Props {
  interval: IntervalFormEntry
  mode: BillingMode
  platform?: string
  enableMultipliers?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function IntervalRow(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    // 检测所有价格字段是否都为空
    const isEmpty = computed(() => {
      const iv = props.interval
      return (iv.input_price == null || iv.input_price === '') &&
        (iv.output_price == null || iv.output_price === '') &&
        (iv.cache_write_price == null || iv.cache_write_price === '') &&
        (iv.cache_write_1h_price == null || iv.cache_write_1h_price === '') &&
        (iv.cache_write_12h_price == null || iv.cache_write_12h_price === '') &&
        (iv.cache_read_price == null || iv.cache_read_price === '') &&
        (iv.input_multiplier == null || iv.input_multiplier === '') &&
        (iv.output_multiplier == null || iv.output_multiplier === '') &&
        (iv.cache_write_multiplier == null || iv.cache_write_multiplier === '') &&
        (iv.cache_read_multiplier == null || iv.cache_read_multiplier === '') &&
        (iv.per_request_price == null || iv.per_request_price === '')
    })

    function emitField(field: keyof IntervalFormEntry, value: string | number | null) {
      emit('update', { ...props.interval, [field]: value === '' ? null : value })
    }

    function toInt(val: string): number {
      const n = parseInt(val, 10)
      return isNaN(n) ? 0 : n
    }

    function toIntOrNull(val: string): number | null {
      if (val === '') return null
      const n = parseInt(val, 10)
      return isNaN(n) ? null : n
    }

    return { t, emitField, toInt, toIntOrNull, emit, isEmpty }
  }, props)
  const { t, emitField, toInt, toIntOrNull, emit, isEmpty } = $s
  return (
    <>
      <div className={cls("flex items-start gap-2 rounded border p-2", isEmpty.value ? 'border-red-400 bg-red-50/[0.15] dark:border-red-500 dark:bg-red-950/20' : 'border-[var(--surface-edge)] surface-inset', props.className)}>
              {props.mode === 'token' ? <div className="pricing-interval-grid grid min-w-0 flex-1 gap-2">
                    <div>
                      <label className="text-xs surface-muted">{t('admin.channels.form.minTokens')}</label>
                      <input className="input mt-0.5 text-xs"
                        value={props.interval.min_tokens}
                        onInput={($event: any) => emitField('min_tokens', toInt(($event.target as HTMLInputElement).value))}
                        type="number"
                        min="0" />
                    </div>
                    <div>
                      <label className="text-xs surface-muted">
                        {t('admin.channels.form.maxTokens')}
                        {" "}
                        <span className="text-gray-300">{t('admin.channels.form.inclusive')}</span>
                      </label>
                      <input className="input mt-0.5 text-xs"
                        value={props.interval.max_tokens ?? ''}
                        onInput={($event: any) => emitField('max_tokens', toIntOrNull(($event.target as HTMLInputElement).value))}
                        type="number"
                        min="0"
                        placeholder={'∞'} />
                    </div>
                    <div>
                      <label className="text-xs surface-muted">
                        {t('admin.channels.form.inputPrice')}
                        {" "}
                        {isEmpty.value ? <span className="text-red-500">*</span> : null}
                        <span className="text-gray-300">$/M</span>
                      </label>
                      <input className="input mt-0.5 text-xs"
                        value={props.interval.input_price ?? ''}
                        onInput={($event: any) => emitField('input_price', ($event.target as HTMLInputElement).value)}
                        type="number"
                        step="any"
                        min="0" />
                    </div>
                    <div>
                      <label className="text-xs surface-muted">
                        {t('admin.channels.form.outputPrice')}
                        {" "}
                        {isEmpty.value ? <span className="text-red-500">*</span> : null}
                        <span className="text-gray-300">$/M</span>
                      </label>
                      <input className="input mt-0.5 text-xs"
                        value={props.interval.output_price ?? ''}
                        onInput={($event: any) => emitField('output_price', ($event.target as HTMLInputElement).value)}
                        type="number"
                        step="any"
                        min="0" />
                    </div>
                    <div>
                      <label className="text-xs surface-muted">
                        {t(props.platform === 'openai' ? 'admin.channels.form.cacheWrite30mPrice' : 'admin.channels.form.cacheWrite5mPriceShort')}
                        {" "}
                        <span className="text-gray-300">$/M</span>
                      </label>
                      <input className="input mt-0.5 text-xs"
                        value={props.interval.cache_write_price ?? ''}
                        onInput={($event: any) => emitField('cache_write_price', ($event.target as HTMLInputElement).value)}
                        type="number"
                        step="any"
                        min="0" />
                    </div>
                    {props.platform !== 'openai' ? <div>
                        <label className="text-xs surface-muted">
                          {t('admin.channels.form.cacheWrite1hPriceShort')}
                          {" "}
                          <span className="text-gray-300">$/M</span>
                        </label>
                        <input className="input mt-0.5 text-xs"
                          value={props.interval.cache_write_1h_price ?? ''}
                          onInput={($event: any) => emitField('cache_write_1h_price', ($event.target as HTMLInputElement).value)}
                          type="number"
                          step="any"
                          min="0" />
                      </div> : null}
                    {props.platform === 'openai' ? <div>
                        <label className="text-xs surface-muted">
                          {t('admin.channels.form.cacheWrite12hPriceShort')}
                          {" "}
                          <span className="text-gray-300">$/M</span>
                        </label>
                        <input className="input mt-0.5 text-xs"
                          value={props.interval.cache_write_12h_price ?? ''}
                          onInput={($event: any) => emitField('cache_write_12h_price', ($event.target as HTMLInputElement).value)}
                          type="number"
                          step="any"
                          min="0" />
                      </div> : null}
                    <div>
                      <label className="text-xs surface-muted">
                        {t('admin.channels.form.cacheReadPriceShort')}
                        {" "}
                        <span className="text-gray-300">$/M</span>
                      </label>
                      <input className="input mt-0.5 text-xs"
                        value={props.interval.cache_read_price ?? ''}
                        onInput={($event: any) => emitField('cache_read_price', ($event.target as HTMLInputElement).value)}
                        type="number"
                        step="any"
                        min="0" />
                    </div>
                    {props.enableMultipliers ? <Fragment><div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.inputMultiplier')}</label>
                          <input className="input mt-0.5 text-xs"
                            value={props.interval.input_multiplier ?? ''}
                            onInput={($event: any) => emitField('input_multiplier', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0.000001" />
                        </div><div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.outputMultiplier')}</label>
                          <input className="input mt-0.5 text-xs"
                            value={props.interval.output_multiplier ?? ''}
                            onInput={($event: any) => emitField('output_multiplier', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0.000001" />
                        </div><div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.cacheWriteMultiplier')}</label>
                          <input className="input mt-0.5 text-xs"
                            value={props.interval.cache_write_multiplier ?? ''}
                            onInput={($event: any) => emitField('cache_write_multiplier', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0.000001" />
                        </div><div>
                          <label className="text-xs surface-muted">{t('admin.channels.form.cacheReadMultiplier')}</label>
                          <input className="input mt-0.5 text-xs"
                            value={props.interval.cache_read_multiplier ?? ''}
                            onInput={($event: any) => emitField('cache_read_multiplier', ($event.target as HTMLInputElement).value)}
                            type="number"
                            step="any"
                            min="0.000001" />
                        </div></Fragment> : null}
                  </div> : <Fragment><div className="w-24">
                    <label className="text-xs surface-muted">
                      {props.mode === 'image' ? t('admin.channels.form.resolution') : t('admin.channels.form.tierLabel')}
                    </label>
                    <input className="input mt-0.5 text-xs"
                      value={props.interval.tier_label}
                      onInput={($event: any) => emitField('tier_label', ($event.target as HTMLInputElement).value)}
                      type="text"
                      placeholder={props.mode === 'image' ? '1K / 2K / 4K' : ''} />
                  </div><div className="w-20">
                    <label className="text-xs surface-muted">{t('admin.channels.form.minTokens')}</label>
                    <input className="input mt-0.5 text-xs"
                      value={props.interval.min_tokens}
                      onInput={($event: any) => emitField('min_tokens', toInt(($event.target as HTMLInputElement).value))}
                      type="number"
                      min="0" />
                  </div><div className="w-20">
                    <label className="text-xs surface-muted">
                      {t('admin.channels.form.maxTokens')}
                      {" "}
                      <span className="text-gray-300">{t('admin.channels.form.inclusive')}</span>
                    </label>
                    <input className="input mt-0.5 text-xs"
                      value={props.interval.max_tokens ?? ''}
                      onInput={($event: any) => emitField('max_tokens', toIntOrNull(($event.target as HTMLInputElement).value))}
                      type="number"
                      min="0"
                      placeholder={'∞'} />
                  </div><div className="flex-1">
                    <label className="text-xs surface-muted">
                      {t('admin.channels.form.perRequestPrice')}
                      {" "}
                      {isEmpty.value ? <span className="text-red-500">*</span> : null}
                      <span className="text-gray-300">$</span>
                    </label>
                    <input className="input mt-0.5 text-xs"
                      value={props.interval.per_request_price ?? ''}
                      onInput={($event: any) => emitField('per_request_price', ($event.target as HTMLInputElement).value)}
                      type="number"
                      step="any"
                      min="0" />
                  </div></Fragment>}
              <button className="mt-4 rounded p-0.5 hover:text-red-500 surface-control surface-muted"
                type="button"
                onClick={() => emit('remove')}><Icon name="x" size="sm" /></button>
            </div>
    </>
  )
}
