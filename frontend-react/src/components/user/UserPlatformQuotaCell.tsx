/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/user/UserPlatformQuotaCell.vue
import { useSetup, computed, useI18n, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { PlatformQuotaItem } from '@/api/admin/users'
import { listPlatformIds } from '@/constants/platformCatalog'

interface Props { quotas?: PlatformQuotaItem[] 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserPlatformQuotaCell(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    // 按平台清单顺序展示；未登记的平台排在最后。
    function platformRank(platform: string): number {
      const index = listPlatformIds().indexOf(platform)
      return index === -1 ? Number.MAX_SAFE_INTEGER : index
    }

    // 仅展示「至少一档限额非空」的平台（配额列，非用量列）
    const configured = computed(() => {
      if (!props.quotas) return []
      return props.quotas
        .filter(
          (q) =>
            q.daily_limit_usd != null ||
            q.weekly_limit_usd != null ||
            q.monthly_limit_usd != null
        )
        .slice()
        .sort((a, b) => platformRank(a.platform) - platformRank(b.platform))
    })

    // 去尾零、最多 2 位小数：100→"100"，90.5→"90.5"，0.42→"0.42"
    function fmtUsd(n: number): string {
      if (n == null || Number.isNaN(n)) return '0'
      return String(Math.round(n * 100) / 100)
    }
    function fmtLimit(n: number | null): string {
      return n == null ? '—' : fmtUsd(n)
    }

    return { t, fmtUsd, fmtLimit, configured }
  }, props)
  const { t, fmtUsd, fmtLimit, configured } = $s
  return (
    <>
      {props.quotas === undefined ? <span className="text-xs surface-muted">…</span> : configured.value.length === 0 ? <span className="text-xs surface-muted">{t('admin.users.platformQuota.cellNotConfigured')}</span> : <div className="space-y-0.5 text-xs">
                {vFor(configured.value, (row) => (<div className="flex items-center gap-2 whitespace-nowrap" key={row.platform}>
                    <span className="w-20 shrink-0 font-mono surface-muted">{row.platform}</span>
                    <span className="surface-muted">
                      {t('admin.users.platformQuota.windowDaily')}
                      {" "}
                      <span className="text-gray-900 dark:text-white">{fmtUsd(row.daily_usage_usd)}/{fmtLimit(row.daily_limit_usd)}</span>
                    </span>
                    <span className="surface-muted">
                      {t('admin.users.platformQuota.windowWeekly')}
                      {" "}
                      <span className="text-gray-900 dark:text-white">{fmtUsd(row.weekly_usage_usd)}/{fmtLimit(row.weekly_limit_usd)}</span>
                    </span>
                    <span className="surface-muted">
                      {t('admin.users.platformQuota.windowMonthly')}
                      {" "}
                      <span className="text-gray-900 dark:text-white">{fmtUsd(row.monthly_usage_usd)}/{fmtLimit(row.monthly_limit_usd)}</span>
                    </span>
                  </div>))}
              </div>}
    </>
  )
}
