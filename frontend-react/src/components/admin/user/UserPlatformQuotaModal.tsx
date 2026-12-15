/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/UserPlatformQuotaModal.vue
import { useSetup, ref, reactive, computed, watch, useI18n, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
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
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const hasActiveSubscription = computed(() =>
      props.user?.subscriptions?.some((s) => s.status === 'active') ?? false
    )

    const loading = ref(false)
    const submitting = ref(false)
    const resetting = reactive<Record<string, boolean>>({})
    const quotas = ref<QuotaRow[]>([])
    // 已保存且至少配置了一档限额的平台。只有这些平台在后端有配额记录，重置用量窗口才有对象。
    const savedConfigured = ref<Set<PlatformQuotaPlatform>>(new Set())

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
      if (!props.user) return
      loading.value = true
      try {
        const data = await adminAPI.users.getPlatformQuotas(props.user.id)
        quotas.value = normalize(data.platform_quotas || [])
        savedConfigured.value = configuredPlatforms(data.platform_quotas || [])
      } catch {
        appStore.showError(t('admin.users.platformQuota.loadFailed'))
        quotas.value = platformQuotaPlatforms().map(emptyRow)
        savedConfigured.value = new Set()
      } finally {
        loading.value = false
      }
    }

    watch(
      () => props.show,
      (s) => { if (s && props.user) load() },
    )

    function onClearAll() {
      // 二次确认：一键清空全部平台的 daily/weekly/monthly 限额属于高风险批量操作，
      // 误点后所有平台变为"无限额"，且本地无 undo 机制（需要逐个手动重填或取消保存）。
      const confirmed = window.confirm(t('admin.users.platformQuota.clearAllConfirm'))
      if (!confirmed) return
      for (const row of quotas.value) {
        row.daily_limit_usd = null
        row.weekly_limit_usd = null
        row.monthly_limit_usd = null
      }
    }

    async function onSave() {
      if (!props.user) return
      // 拒绝非法数值，避免 normalizeLimit 将其静默转换为 null（无限额）。
      const invalid: string[] = []
      for (const row of quotas.value) {
        for (const win of ['daily', 'weekly', 'monthly'] as const) {
          const v = row[`${win}_limit_usd` as const]
          if (typeof v === 'number' && (!Number.isFinite(v) || v < 0)) {
            invalid.push(`${row.platform}.${win}`)
          }
        }
      }
      if (invalid.length > 0) {
        appStore.showError(t('admin.users.platformQuota.invalidNumber', { fields: invalid.join(', ') }))
        return
      }

      submitting.value = true
      try {
        const payload = quotas.value.map((r) => ({
          platform: r.platform,
          daily_limit_usd: normalizeLimit(r.daily_limit_usd),
          weekly_limit_usd: normalizeLimit(r.weekly_limit_usd),
          monthly_limit_usd: normalizeLimit(r.monthly_limit_usd),
        }))
        await adminAPI.users.updatePlatformQuotas(props.user.id, payload)
        appStore.showSuccess(t('admin.users.platformQuota.updateSuccess'))
        emit('success')
        emit('close')
      } catch (e: any) {
        appStore.showError(e?.response?.data?.message || t('admin.users.platformQuota.updateFailed'))
      } finally {
        submitting.value = false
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
      if (!props.user) return
      const windowLabel = t(`admin.users.platformQuota.window${quotaWindow.charAt(0).toUpperCase() + quotaWindow.slice(1)}`)
      const confirmed = window.confirm(
        t('admin.users.platformQuota.reset.confirm', { platform, window: windowLabel })
      )
      if (!confirmed) return
      const key = `${platform}.${quotaWindow}`
      resetting[key] = true
      try {
        const data = await adminAPI.users.resetPlatformQuotaWindow(props.user.id, platform, quotaWindow)
        quotas.value = normalize(data.platform_quotas || [])
        savedConfigured.value = configuredPlatforms(data.platform_quotas || [])
        appStore.showSuccess(t('admin.users.platformQuota.reset.success', { platform, window: windowLabel }))
      } catch (e: any) {
        appStore.showError(e?.response?.data?.message || t('admin.users.platformQuota.reset.failed'))
      } finally {
        resetting[key] = false
      }
    }

    return { t, onSave, resetting, onReset, formatUsage, onClearAll, submitting, loading, hasActiveSubscription, quotas, savedConfigured }
  }, props)
  const { t, onSave, resetting, onReset, formatUsage, onClearAll, submitting, loading, hasActiveSubscription, quotas, savedConfigured } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.platformQuota.title')}
              width="wide"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={($event: any) => $emit('close')}>{t('admin.users.platformQuota.cancel')}</button>
                  <button className="btn btn-primary" type="button" disabled={submitting.value || loading.value} onClick={onSave}>
                    {submitting.value ? t('admin.users.platformQuota.saving') : t('admin.users.platformQuota.save')}
                  </button>
                </div></Fragment>}>
              {props.user ? <div className="space-y-4">
                  {hasActiveSubscription.value ? <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{t('admin.users.platformQuota.subscriptionWarning')}</div> : null}
                  <p className="text-sm surface-muted">{t('admin.users.platformQuota.subtitle', { email: props.user.email })}</p>
                  {loading.value ? <div className="py-10 text-center surface-muted">{t('common.loading')}</div> : <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                      <table className="record-table min-w-full text-sm">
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
                          {vFor(quotas.value, (row) => (<tr className="border-b border-[var(--surface-edge)]" key={row.platform}>
                              <td className="px-3 py-2 font-mono text-gray-900 dark:text-white">{row.platform}</td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1">
                                  <input className="input w-24"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder={t('admin.users.platformQuota.placeholder')}
                                    value={row.daily_limit_usd ?? ''}
                                    onChange={($event: any) => { row.daily_limit_usd = toNumber($event.target.value) }} />
                                  <button className="text-xs hover:text-amber-500 disabled:opacity-50 surface-control surface-muted"
                                    type="button"
                                    disabled={!!resetting[`${row.platform}.daily`] || !savedConfigured.value.has(row.platform)}
                                    title={t(savedConfigured.value.has(row.platform) ? 'admin.users.platformQuota.reset.button' : 'admin.users.platformQuota.reset.unavailable')}
                                    onClick={($event: any) => onReset(row.platform, 'daily')}>↻</button>
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1">
                                  <input className="input w-24"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder={t('admin.users.platformQuota.placeholder')}
                                    value={row.weekly_limit_usd ?? ''}
                                    onChange={($event: any) => { row.weekly_limit_usd = toNumber($event.target.value) }} />
                                  <button className="text-xs hover:text-amber-500 disabled:opacity-50 surface-control surface-muted"
                                    type="button"
                                    disabled={!!resetting[`${row.platform}.weekly`] || !savedConfigured.value.has(row.platform)}
                                    title={t(savedConfigured.value.has(row.platform) ? 'admin.users.platformQuota.reset.button' : 'admin.users.platformQuota.reset.unavailable')}
                                    onClick={($event: any) => onReset(row.platform, 'weekly')}>↻</button>
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1">
                                  <input className="input w-24"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder={t('admin.users.platformQuota.placeholder')}
                                    value={row.monthly_limit_usd ?? ''}
                                    onChange={($event: any) => { row.monthly_limit_usd = toNumber($event.target.value) }} />
                                  <button className="text-xs hover:text-amber-500 disabled:opacity-50 surface-control surface-muted"
                                    type="button"
                                    disabled={!!resetting[`${row.platform}.monthly`] || !savedConfigured.value.has(row.platform)}
                                    title={t(savedConfigured.value.has(row.platform) ? 'admin.users.platformQuota.reset.button' : 'admin.users.platformQuota.reset.unavailable')}
                                    onClick={($event: any) => onReset(row.platform, 'monthly')}>↻</button>
                                </div>
                              </td>
                              <td className="px-3 py-2 text-xs surface-muted">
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
                    </div>}
                </div> : null}
            </BaseDialog>
    </>
  )
}
