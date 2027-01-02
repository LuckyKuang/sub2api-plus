/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import { platformQuotaPlatforms } from '@/api/admin/users'
import type { AdminUser, PlatformQuotaItem, PlatformQuotaPlatform, PlatformQuotaWindow } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface QuotaRow {
  platform: PlatformQuotaPlatform
  daily_limit_usd: number | null
  weekly_limit_usd: number | null
  monthly_limit_usd: number | null
  daily_usage_usd: number
  weekly_usage_usd: number
  monthly_usage_usd: number
}

interface Props { show: boolean; user: AdminUser | null
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserPlatformQuotaModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const hasActiveSubscription = props.user?.subscriptions?.some((s) => s.status === 'active') ?? false

  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [resetting, setResetting] = useState<Record<string, boolean>>({})
  const [quotas, setQuotas] = useState<QuotaRow[]>([])
  // 已保存且至少配置了一档限额的平台。只有这些平台在后端有配额记录，重置用量窗口才有对象。
  const [savedConfigured, setSavedConfigured] = useState<Set<PlatformQuotaPlatform>>(() => new Set())

  function configuredPlatforms(items: PlatformQuotaItem[]): Set<PlatformQuotaPlatform> {
    const out = new Set<PlatformQuotaPlatform>()
    for (const it of items) {
      if (it.daily_limit_usd != null || it.weekly_limit_usd != null || it.monthly_limit_usd != null) {
        out.add(it.platform)
      }
    }
    return out
  }

  function emptyRow(p: PlatformQuotaPlatform): QuotaRow {
    return {
      platform: p,
      daily_limit_usd: null,
      weekly_limit_usd: null,
      monthly_limit_usd: null,
      daily_usage_usd: 0,
      weekly_usage_usd: 0,
      monthly_usage_usd: 0,
    }
  }

  function normalize(items: PlatformQuotaItem[]): QuotaRow[] {
    const byPlatform = new Map<string, PlatformQuotaItem>()
    for (const it of items) byPlatform.set(it.platform, it)
    const platforms = platformQuotaPlatforms()
    const rows = platforms.map((p) => {
      const it = byPlatform.get(p)
      if (!it) return emptyRow(p)
      return {
        platform: p,
        daily_limit_usd: it.daily_limit_usd ?? null,
        weekly_limit_usd: it.weekly_limit_usd ?? null,
        monthly_limit_usd: it.monthly_limit_usd ?? null,
        daily_usage_usd: it.daily_usage_usd ?? 0,
        weekly_usage_usd: it.weekly_usage_usd ?? 0,
        monthly_usage_usd: it.monthly_usage_usd ?? 0,
      }
    })
    // 稳健性护栏：保留响应中前端未收录（后端新加）的平台行。整体替换语义下丢弃
    // 这些行，管理员不做任何修改直接保存也会软删其配额（限额 fail-open）。
    // platform 在前端收录前以服务端返回值透传（服务端返回即其白名单成员）。
    for (const it of items) {
      // PUT /admin/users/:id/platform-quotas 是整体替换语义：列表缺平台 = 保存即静默删行。
      if (platforms.includes(it.platform)) continue
      rows.push({
        platform: it.platform as PlatformQuotaPlatform,
        daily_limit_usd: it.daily_limit_usd ?? null,
        weekly_limit_usd: it.weekly_limit_usd ?? null,
        monthly_limit_usd: it.monthly_limit_usd ?? null,
        daily_usage_usd: it.daily_usage_usd ?? 0,
        weekly_usage_usd: it.weekly_usage_usd ?? 0,
        monthly_usage_usd: it.monthly_usage_usd ?? 0,
      })
    }
    return rows
  }

  function formatUsage(n: number): string {
    if (n == null || Number.isNaN(n)) return '-'
    return n.toFixed(2)
  }

  async function load() {
    const user = propsRef.current.user
    if (!user) return
    setLoading(true)
    try {
      const data = await adminAPI.users.getPlatformQuotas(user.id)
      setQuotas(normalize(data.platform_quotas || []))
      setSavedConfigured(configuredPlatforms(data.platform_quotas || []))
    } catch {
      useAppStore.getState().showError(t('admin.users.platformQuota.loadFailed'))
      setQuotas(platformQuotaPlatforms().map(emptyRow))
      setSavedConfigured(new Set())
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!props.show) return
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled && propsRef.current.user) void load()
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  function updateLimit(platform: PlatformQuotaPlatform, field: 'daily_limit_usd' | 'weekly_limit_usd' | 'monthly_limit_usd', value: number) {
    setQuotas(current => current.map(row => row.platform === platform ? { ...row, [field]: value } : row))
  }

  function onClearAll() {
    // 二次确认：一键清空全部平台的 daily/weekly/monthly 限额属于高风险批量操作，
    // 误点后所有平台变为"无限额"，且本地无 undo 机制（需要逐个手动重填或取消保存）。
    const confirmed = window.confirm(t('admin.users.platformQuota.clearAllConfirm'))
    if (!confirmed) return
    setQuotas(current => current.map(row => ({ ...row, daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null })))
  }

  async function onSave() {
    const user = propsRef.current.user
    if (!user) return
    // 拒绝非法数值，避免 normalizeLimit 将其静默转换为 null（无限额）。
    const invalid: string[] = []
    for (const row of quotas) {
      for (const win of ['daily', 'weekly', 'monthly'] as const) {
        const v = row[`${win}_limit_usd` as const]
        if (typeof v === 'number' && (!Number.isFinite(v) || v < 0)) {
          invalid.push(`${row.platform}.${win}`)
        }
      }
    }
    if (invalid.length > 0) {
      useAppStore.getState().showError(t('admin.users.platformQuota.invalidNumber', { fields: invalid.join(', ') }))
      return
    }

    setSubmitting(true)
    try {
      const payload = quotas.map((r) => ({
        platform: r.platform,
        daily_limit_usd: normalizeLimit(r.daily_limit_usd),
        weekly_limit_usd: normalizeLimit(r.weekly_limit_usd),
        monthly_limit_usd: normalizeLimit(r.monthly_limit_usd),
      }))
      await adminAPI.users.updatePlatformQuotas(user.id, payload)
      useAppStore.getState().showSuccess(t('admin.users.platformQuota.updateSuccess'))
      emit('success')
      emit('close')
    } catch (e: any) {
      useAppStore.getState().showError(e?.response?.data?.message || t('admin.users.platformQuota.updateFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  // 仅在合法输入下返回数字：null/undefined/NaN/±Inf/负数 → null（视为"无限额"）。
  // 调用方在保存前拦截非法数值（见 onSave）。
  function normalizeLimit(v: number | null | undefined): number | null {
    if (v === null || v === undefined) return null
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v
    return null
  }

  async function onReset(platform: PlatformQuotaPlatform, quotaWindow: PlatformQuotaWindow) {
    const user = propsRef.current.user
    if (!user) return
    const windowLabel = t(`admin.users.platformQuota.window${quotaWindow.charAt(0).toUpperCase() + quotaWindow.slice(1)}`)
    const confirmed = window.confirm(
      t('admin.users.platformQuota.reset.confirm', { platform, window: windowLabel })
    )
    if (!confirmed) return
    const key = `${platform}.${quotaWindow}`
    setResetting(prev => ({ ...prev, [key]: true }))
    try {
      const data = await adminAPI.users.resetPlatformQuotaWindow(user.id, platform, quotaWindow)
      setQuotas(normalize(data.platform_quotas || []))
      setSavedConfigured(configuredPlatforms(data.platform_quotas || []))
      useAppStore.getState().showSuccess(t('admin.users.platformQuota.reset.success', { platform, window: windowLabel }))
    } catch (e: any) {
      useAppStore.getState().showError(e?.response?.data?.message || t('admin.users.platformQuota.reset.failed'))
    } finally {
      setResetting(prev => ({ ...prev, [key]: false }))
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.users.platformQuota.title')}
        width="wide"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('admin.users.platformQuota.cancel')}</button>
          <button className="btn btn-primary" type="button" disabled={submitting || loading} onClick={onSave}>
            {submitting ? t('admin.users.platformQuota.saving') : t('admin.users.platformQuota.save')}
          </button>
        </div></Fragment>}>
        {props.user ? <div className="space-y-4">
          {hasActiveSubscription ? <div className="surface-subcard border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{t('admin.users.platformQuota.subscriptionWarning')}</div> : null}
          <p className="text-sm surface-muted">{t('admin.users.platformQuota.subtitle', { email: props.user.email })}</p>
          {loading ? <div className="py-10 text-center surface-muted">{t('common.loading')}</div> : <div className="modal-section">
            <div className="record-table-scroll record-table-dialog-scroll table-container platform-quota-scroll overflow-x-auto">
            <table className="record-table platform-quota-table min-w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--surface-edge)] surface-muted">
                  <th className="px-3 py-2 text-left font-medium">{t('admin.users.platformQuota.columns.platform')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('admin.users.platformQuota.columns.daily')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('admin.users.platformQuota.columns.weekly')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('admin.users.platformQuota.columns.monthly')}</th>
                  <th className="px-3 py-2 text-left font-medium">{t('admin.users.platformQuota.columns.usage')}</th>
                </tr>
              </thead>
              <tbody>
                {quotas.map((row) => (<tr className="border-b border-[var(--surface-edge)]" key={row.platform}>
                  <td data-label="" className="px-3 py-2 font-mono text-gray-900 dark:text-white">{row.platform}</td>
                  <td data-label={t('admin.users.platformQuota.columns.daily')} className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <input className="input w-24"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={t('admin.users.platformQuota.placeholder')}
                        value={row.daily_limit_usd ?? ''}
                        onChange={($event: any) => updateLimit(row.platform, 'daily_limit_usd', Number($event.target.value))} />
                      <button className="text-xs hover:text-amber-500 disabled:opacity-50 surface-control surface-muted"
                        type="button"
                        disabled={!!resetting[`${row.platform}.daily`] || !savedConfigured.has(row.platform)}
                        title={t(savedConfigured.has(row.platform) ? 'admin.users.platformQuota.reset.button' : 'admin.users.platformQuota.reset.unavailable')}
                        onClick={() => onReset(row.platform, 'daily')}>↻</button>
                    </div>
                  </td>
                  <td data-label={t('admin.users.platformQuota.columns.weekly')} className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <input className="input w-24"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={t('admin.users.platformQuota.placeholder')}
                        value={row.weekly_limit_usd ?? ''}
                        onChange={($event: any) => updateLimit(row.platform, 'weekly_limit_usd', Number($event.target.value))} />
                      <button className="text-xs hover:text-amber-500 disabled:opacity-50 surface-control surface-muted"
                        type="button"
                        disabled={!!resetting[`${row.platform}.weekly`] || !savedConfigured.has(row.platform)}
                        title={t(savedConfigured.has(row.platform) ? 'admin.users.platformQuota.reset.button' : 'admin.users.platformQuota.reset.unavailable')}
                        onClick={() => onReset(row.platform, 'weekly')}>↻</button>
                    </div>
                  </td>
                  <td data-label={t('admin.users.platformQuota.columns.monthly')} className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <input className="input w-24"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={t('admin.users.platformQuota.placeholder')}
                        value={row.monthly_limit_usd ?? ''}
                        onChange={($event: any) => updateLimit(row.platform, 'monthly_limit_usd', Number($event.target.value))} />
                      <button className="text-xs hover:text-amber-500 disabled:opacity-50 surface-control surface-muted"
                        type="button"
                        disabled={!!resetting[`${row.platform}.monthly`] || !savedConfigured.has(row.platform)}
                        title={t(savedConfigured.has(row.platform) ? 'admin.users.platformQuota.reset.button' : 'admin.users.platformQuota.reset.unavailable')}
                        onClick={() => onReset(row.platform, 'monthly')}>↻</button>
                    </div>
                  </td>
                  <td data-label={t('admin.users.platformQuota.columns.usage')} className="px-3 py-2 text-xs surface-muted">
                    {formatUsage(row.daily_usage_usd)}
                    {" / "}
                    {formatUsage(row.weekly_usage_usd)}
                    {" / "}
                    {formatUsage(row.monthly_usage_usd)}
                  </td>
                </tr>))}
              </tbody>
            </table>
            <p className="mt-3 text-xs surface-muted">{t('admin.users.platformQuota.hint')}</p>
            <div className="mt-3">
              <button className="btn btn-secondary text-sm" type="button" onClick={onClearAll}>{t('admin.users.platformQuota.clearAll')}</button>
            </div>
            </div>
          </div>}
        </div> : null}
      </BaseDialog>
    </>
  )
}
