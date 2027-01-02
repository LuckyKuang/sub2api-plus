import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import type { GatewayIngressTimeoutRule } from '@/api/admin/settings'
import type { SettingsEditorProps } from '../settingsModel'

export default function GatewayIngressTimeouts({ draft, edit, disabled }: SettingsEditorProps & { disabled: boolean }) {
  const { t } = useTranslation()
  const text = (key: string) => t('admin.settings.gatewayIngressTimeouts.' + key)
  const rules = draft.gateway_ingress_timeouts ?? []
  const update = (gateway_ingress_timeouts: GatewayIngressTimeoutRule[]) => edit({ gateway_ingress_timeouts })
  return <section className="card workspace-shell" aria-labelledby="gateway-ingress-timeouts-heading">
    <div className="section-head">
      <div className="card-header-stack">
        <h2 id="gateway-ingress-timeouts-heading" className="text-lg font-semibold text-gray-900 dark:text-white">{text('title')}</h2>
        <p className="mt-1 text-sm surface-muted">{text('description')}</p>
      </div>
    </div>
    <div className="section-body space-y-4">
      {rules.map((rule, index) => {
        const patch = (fields: Partial<GatewayIngressTimeoutRule>) => update(rules.map((row, i) => index === i ? { ...row, ...fields } : row))
        return <div key={index} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,12rem)_auto]">
          <label className="min-w-0">
            <span className="mb-1 block text-sm font-medium surface-muted">{text('domain')}</span>
            <input className="input w-full" type="text" placeholder="a.demo.com" spellCheck={false} disabled={disabled} value={rule.domain}
              onChange={event => patch({ domain: event.target.value })} />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium surface-muted">{text('seconds')}</span>
            <input className="input w-full" type="number" min={1} step={1} disabled={disabled}
              value={Number.isNaN(rule.timeout_seconds) ? '' : rule.timeout_seconds} onChange={event => patch({ timeout_seconds: event.target.valueAsNumber })} />
          </label>
          <button type="button" className="btn btn-secondary justify-self-start" aria-label={t('common.remove') + ' ' + (rule.domain || index + 1)}
            disabled={disabled} onClick={() => update(rules.filter((_, i) => i !== index))}><Icon name="trash" /></button>
        </div>
      })}
      <button type="button" className="btn btn-secondary" disabled={disabled} onClick={() => update([...rules, { domain: '', timeout_seconds: 120 }])}>
        <Icon name="plus" className="mr-1.5" />{text('add')}
      </button>
    </div>
  </section>
}
