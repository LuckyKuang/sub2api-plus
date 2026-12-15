// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/payment/PaymentProviderList.vue
import { useSetup, ref, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { ProviderInstance } from '@/types/payment'
import type { TypeOption } from './providerConfig'
import { getAvailableTypes } from './providerConfig'
import { Icon } from '@/components/common/Icon'
import ProviderCard from '@/components/payment/ProviderCard'

interface Props {
  providers: ProviderInstance[]
  loading: boolean
  canCreate: boolean
  enabledPaymentTypes: string[]
  allPaymentTypes: TypeOption[]
  redirectLabel: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PaymentProviderList(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    const localProviders = ref<ProviderInstance[]>([])

    watch(() => props.providers, (val) => {
      localProviders.value = [...val]
    }, { immediate: true })

    function onDragEnd() {
      const updates = localProviders.value.map((p, idx) => ({
        id: p.id,
        sort_order: idx,
      }))
      emit('reorder', updates)
    }

    function isEnabled(providerKey: string): boolean {
      return props.enabledPaymentTypes.includes(providerKey)
    }

    function getTypes(providerKey: string): TypeOption[] {
      return getAvailableTypes(providerKey, props.allPaymentTypes, props.redirectLabel)
        .map(opt => opt.label === opt.value
          ? { ...opt, label: t(`payment.methods.${opt.value}`, opt.value) }
          : opt,
        )
    }

    return { t, emit, onDragEnd, isEnabled, getTypes, localProviders }
  }, props)
  const { t, emit, onDragEnd, isEnabled, getTypes, localProviders } = $s
  return (
    <>
      <div className={cls("card", props.className)}>
              <div className="border-b border-[var(--surface-edge)] px-4 py-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.settings.payment.providerManagement')}</h2>
                    <p className="mt-0.5 text-xs surface-muted">{t('admin.settings.payment.providerManagementDesc')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={($event: any) => emit('refresh')}
                      disabled={props.loading}
                      title={t('common.refresh')}><Icon className={cls(props.loading ? 'animate-spin' : '')} name="refresh" size="sm" /></button>
                    <button className={cls(props.canCreate
                    ? 'btn btn-primary btn-sm'
                    : 'btn btn-secondary btn-sm cursor-not-allowed opacity-50')}
                      type="button"
                      onClick={($event: any) => emit('create')}
                      disabled={!props.canCreate}>{t('admin.settings.payment.createProvider')}</button>
                  </div>
                </div>
              </div>
              <div className="p-4">
                {props.loading && !props.providers.length ? <div className="flex items-center justify-center py-6">
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary-500 border-t-transparent"></div>
                  </div> : null}
                {props.providers.length ? <div className="space-y-3">
                    {vFor(localProviders.value, (p) => (<div className="flex items-start gap-2" key={p.id}>
                        <div className="drag-handle mt-3 flex cursor-grab items-center text-gray-300 hover:text-gray-500 active:cursor-grabbing dark:text-dark-600 dark:hover:text-dark-400">
                          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                            <path d="M7 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM7 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM7 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"></path>
                          </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                          <ProviderCard provider={p}
                            enabled={isEnabled(p.provider_key)}
                            availableTypes={getTypes(p.provider_key)}
                            onToggleField={(field) => emit('toggleField', p, field)}
                            onToggleType={(type) => emit('toggleType', p, type)}
                            onEdit={($event: any) => emit('edit', p)}
                            onDelete={($event: any) => emit('delete', p)} />
                        </div>
                      </div>))}
                  </div> : !props.loading ? <div className="py-6 text-center">
                    <p className="text-sm surface-muted">
                      {props.canCreate
                  ? t('admin.settings.payment.noProviders')
                  : t('admin.settings.payment.enableTypesFirst')}
                    </p>
                    {props.canCreate ? <button className="btn btn-primary btn-sm mt-2" type="button" onClick={($event: any) => emit('create')}>{t('admin.settings.payment.createProvider')}</button> : null}
                  </div> : null}
              </div>
            </div>
    </>
  )
}
