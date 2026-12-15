// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/settings/RechargeBonusTierEditor.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import {
  MAX_RECHARGE_BONUS_PERCENT,
  MAX_RECHARGE_BONUS_TIERS,
  describeRechargeBonusIntervals,
  formatRechargeBonusNumber,
  isDuplicateRechargeBonusMinAmount,
  isRechargeBonusMinAmountValid,
  isRechargeBonusPercentValidForMode,
  normalizeRechargeBonusMode,
  sanitizeRechargeBonusTiersForSubmit,
  type RechargeBonusInterval,
  type RechargeBonusMode,
  type RechargeBonusTierDraft,
} from '@/utils/rechargeBonus'
import { Icon } from '@/components/common/Icon'

type RowError = '' | 'invalidMinAmount' | 'invalidPercent' | 'invalidDiscountPercent' | 'duplicateMinAmount'

interface Props {
  modelValue?: RechargeBonusTierDraft[] | null
  mode?: RechargeBonusMode | string | null
  notice?: string | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function RechargeBonusTierEditor(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const tiers = computed(() => props.modelValue ?? [])
    const currentMode = computed<RechargeBonusMode>(() => normalizeRechargeBonusMode(props.mode))

    const modeOptions = computed<{ value: RechargeBonusMode; label: string }[]>(() => [
      { value: 'bonus', label: t('admin.settings.payment.rechargeBonus.modeBonus') },
      { value: 'discount', label: t('admin.settings.payment.rechargeBonus.modeDiscount') },
    ])

    const intervals = computed(() => describeRechargeBonusIntervals(sanitizeRechargeBonusTiersForSubmit(tiers.value)))

    function setMode(mode: RechargeBonusMode) {
      if (mode === currentMode.value) return
      emit('update:mode', mode)
    }

    function cloneTiers(): RechargeBonusTierDraft[] {
      return tiers.value.map((tier) => ({ min_amount: tier.min_amount, bonus_percent: tier.bonus_percent }))
    }

    function addTier() {
      if (tiers.value.length >= MAX_RECHARGE_BONUS_TIERS) return
      emit('update:modelValue', [...cloneTiers(), { min_amount: null, bonus_percent: null }])
    }

    function removeTier(index: number) {
      const next = cloneTiers()
      next.splice(index, 1)
      emit('update:modelValue', next)
    }

    function parseNumberInput(event: Event): number | null {
      const raw = (event.target as HTMLInputElement).value
      if (raw === '') return null
      const parsed = Number(raw)
      return Number.isFinite(parsed) ? parsed : null
    }

    function onMinAmountInput(index: number, event: Event) {
      const next = cloneTiers()
      next[index]!.min_amount = parseNumberInput(event)
      emit('update:modelValue', next)
    }

    function onPercentInput(index: number, event: Event) {
      const next = cloneTiers()
      next[index]!.bonus_percent = parseNumberInput(event)
      emit('update:modelValue', next)
    }

    function rowError(index: number): RowError {
      const tier = tiers.value[index]
      if (!tier) return ''
      if (tier.min_amount !== null && !isRechargeBonusMinAmountValid(tier.min_amount)) return 'invalidMinAmount'
      if (tier.bonus_percent !== null && !isRechargeBonusPercentValidForMode(tier.bonus_percent, currentMode.value)) {
        return currentMode.value === 'discount' && isRechargeBonusPercentValidForMode(tier.bonus_percent, 'bonus')
          ? 'invalidDiscountPercent'
          : 'invalidPercent'
      }
      if (isDuplicateRechargeBonusMinAmount(tiers.value, index)) return 'duplicateMinAmount'
      return ''
    }

    function rowIncomplete(index: number): boolean {
      const tier = tiers.value[index]
      return !!tier && (tier.min_amount === null || tier.bonus_percent === null)
    }

    function intervalLabel(interval: RechargeBonusInterval): string {
      const from = formatRechargeBonusNumber(interval.from)
      const percent = formatRechargeBonusNumber(interval.percent)
      const discount = currentMode.value === 'discount'
      if (interval.to === null) {
        if (interval.percent <= 0) return t('admin.settings.payment.rechargeBonus.previewOpenNone', { from })
        return discount
          ? t('admin.settings.payment.rechargeBonus.previewOpenDiscount', { from, percent })
          : t('admin.settings.payment.rechargeBonus.previewOpen', { from, percent })
      }
      const to = formatRechargeBonusNumber(interval.to)
      if (interval.percent <= 0) return t('admin.settings.payment.rechargeBonus.previewRangeNone', { from, to })
      return discount
        ? t('admin.settings.payment.rechargeBonus.previewRangeDiscount', { from, to, percent })
        : t('admin.settings.payment.rechargeBonus.previewRange', { from, to, percent })
    }

    return { t, addTier, setMode, onMinAmountInput, onPercentInput, removeTier, rowError, rowIncomplete, intervalLabel, emit, tiers, modeOptions, currentMode, intervals }
  }, props)
  const { t, addTier, setMode, onMinAmountInput, onPercentInput, removeTier, rowError, rowIncomplete, intervalLabel, emit, tiers, modeOptions, currentMode, intervals } = $s
  return (
    <>
      <div className={cls("card", props.className)} data-testid="recharge-bonus-tier-editor">
              <div className="border-b border-[var(--surface-edge)] px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.settings.payment.rechargeBonus.label')}</h2>
                    <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.payment.rechargeBonus.hint')}</p>
                  </div>
                  <button className="btn btn-primary btn-sm shrink-0"
                    type="button"
                    disabled={tiers.value.length >= MAX_RECHARGE_BONUS_TIERS}
                    data-testid="recharge-bonus-tier-add"
                    onClick={addTier}>
                    <Icon className="mr-1" name="plus" size="sm" />
                    {" "}
                    {t('admin.settings.payment.rechargeBonus.addTier')}
                  </button>
                </div>
              </div>
              <div className="space-y-4 p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="text-sm font-medium surface-muted">{t('admin.settings.payment.rechargeBonus.modeLabel')}</span>
                  <div className="segmented-control" role="group" aria-label={t('admin.settings.payment.rechargeBonus.modeLabel')}>
                    {vFor(modeOptions.value, (option) => (<button className="segmented-option"
                        type="button"
                        aria-pressed={currentMode.value === option.value}
                        data-testid={`recharge-bonus-mode-${option.value}`}
                        onClick={($event: any) => setMode(option.value)}
                        key={option.value}>{option.label}</button>))}
                  </div>
                  <span className="text-xs surface-muted">
                    {currentMode.value === 'discount'
                  ? t('admin.settings.payment.rechargeBonus.modeDiscountHint')
                  : t('admin.settings.payment.rechargeBonus.modeBonusHint')}
                  </span>
                </div>
                {tiers.value.length === 0 ? <div className="rounded-lg border border-dashed border-[var(--surface-edge)] px-4 py-3 text-sm surface-muted">{t('admin.settings.payment.rechargeBonus.empty')}</div> : <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-3 surface-inset px-3 py-2 text-xs font-medium surface-muted">
                      <span>{t('admin.settings.payment.rechargeBonus.minAmountLabel')}</span>
                      <span>
                        {currentMode.value === 'discount'
                    ? t('admin.settings.payment.rechargeBonus.percentLabelDiscount')
                    : t('admin.settings.payment.rechargeBonus.percentLabel')}
                      </span>
                      <span></span>
                    </div>
                    <div className="divide-y divide-[var(--surface-edge)]">
                      {vFor(tiers.value, (tier, index) => (<div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-3 px-3 py-2"
                          data-testid="recharge-bonus-tier-row"
                          key={index}>
                          <input className="input py-2"
                            value={tier.min_amount ?? ''}
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="100"
                            data-testid="recharge-bonus-tier-min-input"
                            onInput={($event: any) => onMinAmountInput(index, $event)} />
                          <div className="relative">
                            <input className={cls(['input py-2', currentMode.value === 'discount' ? 'pr-16' : 'pr-8'])}
                              value={tier.bonus_percent ?? ''}
                              type="number"
                              step="0.01"
                              min="0"
                              max={currentMode.value === 'discount' ? 99.99 : MAX_RECHARGE_BONUS_PERCENT}
                              placeholder="20"
                              data-testid="recharge-bonus-tier-percent-input"
                              onInput={($event: any) => onPercentInput(index, $event)} />
                            <span className={cls("pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-xs font-medium", currentMode.value === 'discount' ? 'text-red-600 dark:text-red-400' : 'text-gray-400')}>{currentMode.value === 'discount' ? '% OFF' : '%'}</span>
                          </div>
                          <button className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-red-50/25 hover:text-red-600 dark:hover:surface-hover dark:hover:text-red-400 surface-control surface-muted"
                            type="button"
                            title={t('admin.settings.payment.rechargeBonus.removeTier')}
                            data-testid="recharge-bonus-tier-remove"
                            onClick={($event: any) => removeTier(index)}><Icon name="x" size="sm" /></button>
                          {rowError(index) ? <p className="col-span-3 -mt-1 text-xs text-red-600 dark:text-red-400" data-testid="recharge-bonus-tier-error">{t(`admin.settings.payment.rechargeBonus.${rowError(index)}`)}</p> : rowIncomplete(index) ? <p className="col-span-3 -mt-1 text-xs surface-muted" data-testid="recharge-bonus-tier-incomplete">{t('admin.settings.payment.rechargeBonus.incompleteRow')}</p> : null}
                        </div>))}
                    </div>
                  </div>}
                {intervals.value.length > 0 ? <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs surface-muted" data-testid="recharge-bonus-tier-preview">
                    <span className="font-medium surface-muted">{t('admin.settings.payment.rechargeBonus.previewTitle')}</span>
                    {vFor(intervals.value, (interval, index) => (<span className="rounded-md surface-inset px-2 py-0.5" key={index}>{intervalLabel(interval)}</span>))}
                  </p> : null}
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <label className="input-label">{t('admin.settings.payment.rechargeBonus.noticeLabel')}</label>
                  <textarea className="input"
                    value={props.notice ?? ''}
                    rows="3"
                    placeholder={t('admin.settings.payment.rechargeBonus.noticePlaceholder')}
                    data-testid="recharge-bonus-notice-input"
                    onInput={($event: any) => emit('update:notice', ($event.target as HTMLTextAreaElement).value)}></textarea>
                  <p className="mt-1 text-xs surface-muted">{t('admin.settings.payment.rechargeBonus.noticeHint')}</p>
                </div>
              </div>
            </div>
    </>
  )
}
