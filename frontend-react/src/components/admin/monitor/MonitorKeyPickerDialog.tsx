/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorKeyPickerDialog.vue
import { useSetup, ref, computed, watch, useI18n, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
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
  const props = withDefaults(rawProps, {
  userGroupRates: () => ({}),
})
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()

    const search = ref('')

    watch(() => props.show, (shown) => {
      if (!shown) search.value = ''
    })

    const filteredKeys = computed<ApiKey[]>(() => {
      const q = search.value.trim().toLowerCase()
      return props.keys.filter((k) => {
        if (k.group?.platform !== props.provider) return false
        if (!q) return true
        return (
          k.name.toLowerCase().includes(q) ||
          k.key.toLowerCase().includes(q) ||
          (k.group?.name || '').toLowerCase().includes(q)
        )
      })
    })

    return { t, search, filteredKeys }
  }, props)
  const { t, search, filteredKeys } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.channelMonitor.form.selectKeyTitle')}
              width="wide"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                </div></Fragment>}>
              <div className="space-y-3">
                <p className="text-xs surface-muted">{t('admin.channelMonitor.form.selectKeyHint')}</p>
                <div className="relative">
                  <input className="input pl-9"
                    type="text"
                    placeholder={t('keys.searchPlaceholder')}
                    value={search.value ?? ''}
                    onChange={($event: any) => { search.value = $event.target.value }} />
                  <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.35-4.35"></path></svg>
                </div>
                {props.loading ? <div className="py-6 text-center text-sm surface-muted">{t('common.loading')}</div> : filteredKeys.value.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.channelMonitor.form.noActiveKey')}</div> : <div className="record-table-scroll max-h-96 overflow-auto rounded-lg border border-[var(--surface-edge)]">
                    <table className="record-table record-table-compact w-full text-sm">
                      <thead className="sticky top-0 z-10">
                        <tr className="text-left text-xs font-medium uppercase tracking-wider surface-muted">
                          <th className="px-3 py-2">{t('common.name')}</th>
                          <th className="px-3 py-2">{t('keys.apiKey')}</th>
                          <th className="px-3 py-2">{t('keys.group')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {vFor(filteredKeys.value, (k) => (<tr className="cursor-pointer hover:surface-hover" onClick={($event: any) => $emit('pick', k)} key={k.id}>
                            <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">{k.name}</td>
                            <td className="px-3 py-2 font-mono text-xs surface-muted">{maskApiKey(k.key)}</td>
                            <td className="px-3 py-2">
                              {k.group ? <GroupBadge name={k.group.name}
                                  platform={k.group.platform}
                                  subscriptionType={k.group.subscription_type}
                                  rateMultiplier={k.group.rate_multiplier}
                                  userRateMultiplier={props.userGroupRates[k.group.id]} /> : <span className="text-xs surface-muted">—</span>}
                            </td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>}
              </div>
            </BaseDialog>
    </>
  )
}
