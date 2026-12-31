import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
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

const PROVIDER_KEY_LABELS: Record<string, string> = {
  easypay: 'admin.settings.payment.providerEasypay',
  alipay: 'admin.settings.payment.providerAlipay',
  wxpay: 'admin.settings.payment.providerWxpay',
  stripe: 'admin.settings.payment.providerStripe',
  airwallex: 'admin.settings.payment.providerAirwallex',
}

export default function ProviderCard(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()

  const keyLabel = t(PROVIDER_KEY_LABELS[props.provider.provider_key] || props.provider.provider_key)
  const modeLabel = props.provider.payment_mode === PAYMENT_MODE_QRCODE ? t('admin.settings.payment.modeQRCode')
    : props.provider.payment_mode === PAYMENT_MODE_POPUP ? t('admin.settings.payment.modePopup')
      : props.provider.payment_mode === PAYMENT_MODE_REDIRECT ? t('admin.settings.payment.modeRedirect')
        : ''

  function isSelected(type: string): boolean {
    return Array.isArray(props.provider.supported_types) && props.provider.supported_types.includes(type)
  }

  return (
    <div className={cls([
      'group relative rounded-xl border transition-all',
      props.enabled ? 'border-[var(--surface-edge)] bg-linear-to-r from-emerald-500/[0.05] to-transparent' : 'border-[var(--surface-edge)] surface-inset opacity-50',
    ], props.className)}
      title={!props.enabled ? t('admin.settings.payment.typeDisabled') + ' — ' + t('admin.settings.payment.enableTypesFirst') : undefined}>
      <div className={cls([
        'flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-2.5',
        !props.enabled && 'pointer-events-none',
      ])}>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className={cls([
            'rounded-lg p-1.5',
            props.provider.enabled && props.enabled ? 'bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-md shadow-emerald-500/20' : 'surface-inset',
          ])}>
            <Icon className={cls(props.provider.enabled && props.enabled ? '' : 'text-gray-400')}
              name="server"
              size="sm" />
          </div>
          <span className="text-sm font-medium text-gray-900 dark:text-white">{props.provider.name}</span>
          <span className="text-xs surface-muted">{keyLabel}</span>
          {props.provider.payment_mode ? <span className="text-xs surface-muted">{"· "}{modeLabel}</span> : null}
          {props.enabled && props.availableTypes.length ? <span className="text-xs text-gray-300 dark:text-gray-600">|</span> : null}
          {props.enabled ? <div className="flex min-w-0 flex-wrap items-center gap-1">
            {props.availableTypes.map(pt => (
              <button className={cls([
                'rounded-md px-2 py-0.5 text-xs font-medium transition-all',
                isSelected(pt.value)
                  ? 'bg-primary-500 text-white'
                  : 'surface-inset text-gray-400 dark:text-gray-500',
              ])}
                type="button"
                onClick={() => emit('toggleType', pt.value)}
                key={pt.value}>{pt.label}</button>
            ))}
          </div> : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <ToggleSwitch label={t('common.enabled')} checked={props.provider.enabled} onToggle={() => emit('toggleField', 'enabled')} />
          <ToggleSwitch label={t('admin.settings.payment.refundEnabled')}
            checked={props.provider.refund_enabled}
            onToggle={() => emit('toggleField', 'refund_enabled')} />
          {props.provider.refund_enabled ? <ToggleSwitch label={t('admin.settings.payment.allowUserRefund')}
            checked={props.provider.allow_user_refund}
            onToggle={() => emit('toggleField', 'allow_user_refund')} /> : null}
          <div className="table-actions border-l border-[var(--surface-edge)] pl-3">
            <button className="table-action" type="button" onClick={() => emit('edit')}><Icon name="edit" size="sm" /><span className="text-xs">{t('common.edit')}</span></button>
            <button className="table-action table-action-danger" type="button" onClick={() => emit('delete')}><Icon name="trash" size="sm" /><span className="text-xs">{t('common.delete')}</span></button>
          </div>
        </div>
      </div>
    </div>
  )
}
