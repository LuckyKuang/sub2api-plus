/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/user/PlatformCostCell.vue
import { useSetup, useI18n } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { PlatformUsage } from '@/api/admin/dashboard'

interface Props {
  usage?: PlatformUsage

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlatformCostCell(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    return { t }
  }, props)
  const { t } = $s
  return (
    <>
      {props.usage ? <div className="text-sm">
                <div className="flex items-center gap-1.5">
                  <span className="surface-muted">{t('admin.users.today')}:</span>
                  <span className="font-medium text-gray-900 dark:text-white">${props.usage.today_actual_cost.toFixed(4)}</span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span className="surface-muted">{t('admin.users.total')}:</span>
                  <span className="font-medium text-gray-900 dark:text-white">${props.usage.total_actual_cost.toFixed(4)}</span>
                </div>
              </div> : <span className="text-sm surface-muted">—</span>}
    </>
  )
}
