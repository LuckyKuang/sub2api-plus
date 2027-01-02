import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ApiKey } from '@/types'
import type { Provider } from '@/api/admin/channelMonitor'
import { maskApiKey } from '@/utils/maskApiKey'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { GroupBadge } from '@/components/common/GroupBadge'

interface Props {
  show: boolean
  loading: boolean
  keys: ApiKey[]
  provider: Provider
  userGroupRates?: Record<number, number>

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorKeyPickerDialog(rawProps: Props) {
  const userGroupRates = rawProps.userGroupRates ?? {}
  const { t } = useTranslation()
  const emit = (event: string, ...args: any[]) => { const handler = (rawProps as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!rawProps.show) setSearch('')
  }, [rawProps.show])

  const q = search.trim().toLowerCase()
  const filteredKeys: ApiKey[] = rawProps.keys.filter((k) => {
    if (k.group?.platform !== rawProps.provider) return false
    if (!q) return true
    return (
      k.name.toLowerCase().includes(q) ||
      k.key.toLowerCase().includes(q) ||
      (k.group?.name || '').toLowerCase().includes(q)
    )
  })

  return (
    <BaseDialog open={rawProps.show}
      title={t('admin.channelMonitor.form.selectKeyTitle')}
      width="wide"
      onClose={() => emit('close')}
      footer={<><div className="flex justify-end">
        <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.cancel')}</button>
      </div></>}>
      <div className="modal-section">
        <p className="text-xs surface-muted">{t('admin.channelMonitor.form.selectKeyHint')}</p>
        <div className="relative">
          <input className="input pl-9"
            type="text"
            placeholder={t('keys.searchPlaceholder')}
            value={search ?? ''}
            onChange={($event: any) => { setSearch($event.target.value) }} />
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.35-4.35"></path></svg>
        </div>
        {rawProps.loading ? <div className="py-6 text-center text-sm surface-muted">{t('common.loading')}</div> : filteredKeys.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.channelMonitor.form.noActiveKey')}</div> : <div className="record-table-scroll max-h-96 overflow-auto surface-subcard">
          <table className="record-table record-table-cards record-table-compact w-full text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="text-left text-xs font-medium uppercase tracking-wider surface-muted">
                <th className="px-3 py-2">{t('common.name')}</th>
                <th className="px-3 py-2">{t('keys.apiKey')}</th>
                <th className="px-3 py-2">{t('keys.group')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-edge)]">
              {filteredKeys.map(k => (
                <tr className="cursor-pointer hover:surface-hover" onClick={() => emit('pick', k)} key={k.id}>
                  <td data-label={t('common.name')} data-primary className="px-3 py-2 font-medium text-gray-900 dark:text-white">{k.name}</td>
                  <td data-label={t('keys.apiKey')} className="px-3 py-2 font-mono text-xs surface-muted">{maskApiKey(k.key)}</td>
                  <td data-label={t('keys.group')} className="px-3 py-2">
                    {k.group ? <GroupBadge name={k.group.name}
                      platform={k.group.platform}
                      subscriptionType={k.group.subscription_type}
                      rateMultiplier={k.group.rate_multiplier}
                      userRateMultiplier={userGroupRates?.[k.group.id]} /> : <span className="text-xs surface-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      </div>
    </BaseDialog>
  )
}
