// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/payment/ProviderCard.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { ProviderInstance } from '@/types/payment'
import type { TypeOption } from './providerConfig'
import { PAYMENT_MODE_QRCODE, PAYMENT_MODE_POPUP, PAYMENT_MODE_REDIRECT } from './providerConfig'
import { Icon } from '@/components/common/Icon'
import ToggleSwitch from '@/components/payment/ToggleSwitch'

interface Props {
  provider: ProviderInstance
  enabled: boolean
  availableTypes: TypeOption[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProviderCard(props: Props) {
  const $s = useSetup((props: Props) => {


    const PROVIDER_KEY_LABELS: Record<string, string> = {
      easypay: 'admin.settings.payment.providerEasypay',
      alipay: 'admin.settings.payment.providerAlipay',
      wxpay: 'admin.settings.payment.providerWxpay',
      stripe: 'admin.settings.payment.providerStripe',
      airwallex: 'admin.settings.payment.providerAirwallex',
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    const keyLabel = computed(() => t(PROVIDER_KEY_LABELS[props.provider.provider_key] || props.provider.provider_key))

    const modeLabel = computed(() => {
      if (props.provider.payment_mode === PAYMENT_MODE_QRCODE) return t('admin.settings.payment.modeQRCode')
      if (props.provider.payment_mode === PAYMENT_MODE_POPUP) return t('admin.settings.payment.modePopup')
      if (props.provider.payment_mode === PAYMENT_MODE_REDIRECT) return t('admin.settings.payment.modeRedirect')
      return ''
    })

    function isSelected(type: string): boolean {
      return Array.isArray(props.provider.supported_types) && props.provider.supported_types.includes(type)
    }

    return { t, emit, isSelected, keyLabel, modeLabel }
  }, props)
  const { t, emit, isSelected, keyLabel, modeLabel } = $s
  return (
    <>
      <div className={cls([
            'group relative rounded-lg border transition-all',
            props.enabled ? 'border-[var(--surface-edge)]' : 'border-[var(--surface-edge)] surface-inset opacity-50',
          ], props.className)}
              title={!props.enabled ? t('admin.settings.payment.typeDisabled') + ' — ' + t('admin.settings.payment.enableTypesFirst') : undefined}>
              <div className={cls([
            'flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-2.5',
            !props.enabled && 'pointer-events-none',
          ])}>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <div className={cls([
                'rounded-md p-1.5',
                props.provider.enabled && props.enabled ? 'bg-green-100/[0.15] dark:bg-green-900/30' : 'surface-inset',
              ])}>
                    <Icon className={cls(props.provider.enabled && props.enabled ? 'text-green-600 dark:text-green-400' : 'text-gray-400')}
                      name="server"
                      size="sm" />
                  </div>
                  <span className="text-sm font-medium text-gray-900 dark:text-white">{props.provider.name}</span>
                  <span className="text-xs surface-muted">{keyLabel.value}</span>
                  {props.provider.payment_mode ? <span className="text-xs surface-muted">{"· "}{modeLabel.value}</span> : null}
                  {props.enabled && props.availableTypes.length ? <span className="text-xs text-gray-300 dark:text-gray-600">|</span> : null}
                  {props.enabled ? <div className="flex min-w-0 flex-wrap items-center gap-1">
                      {vFor(props.availableTypes, (pt) => (<button className={cls([
                    'rounded px-2 py-0.5 text-xs font-medium transition-all',
                    isSelected(pt.value)
                      ? 'bg-primary-500 text-white'
                      : 'surface-inset text-gray-400 dark:text-gray-500',
                  ])}
                          type="button"
                          onClick={($event: any) => emit('toggleType', pt.value)}
                          key={pt.value}>{pt.label}</button>))}
                    </div> : null}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-4">
                  <ToggleSwitch label={t('common.enabled')} checked={props.provider.enabled} onToggle={($event: any) => emit('toggleField', 'enabled')} />
                  <ToggleSwitch label={t('admin.settings.payment.refundEnabled')}
                    checked={props.provider.refund_enabled}
                    onToggle={($event: any) => emit('toggleField', 'refund_enabled')} />
                  {props.provider.refund_enabled ? <ToggleSwitch label={t('admin.settings.payment.allowUserRefund')}
                      checked={props.provider.allow_user_refund}
                      onToggle={($event: any) => emit('toggleField', 'allow_user_refund')} /> : null}
                  <div className="table-actions border-l border-[var(--surface-edge)] pl-3">
                    <button className="table-action" type="button" onClick={($event: any) => emit('edit')}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
                    <button className="table-action table-action-danger" type="button" onClick={($event: any) => emit('delete')}><Icon name="trash" size="sm" /><span className="text-xs">{t('common.delete')}</span></button>
                  </div>
                </div>
              </div>
            </div>
    </>
  )
}
