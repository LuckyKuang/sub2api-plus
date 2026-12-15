/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/modelPlaza/PlazaGroupSection.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { ModelPlazaGroup, PlazaModel } from '@/api/modelPlaza'
import type { GroupPlatform, SubscriptionType } from '@/types'
import { platformBorderStrongClass } from '@/utils/platformColors'
import { hasPeakRate, formatPeakRateWindow, serverTimezoneLabel } from '@/utils/peak-rate'
import { useAppStore } from '@/lib/vueCompatServices'
import { GroupBadge } from '@/components/common/GroupBadge'
import { Icon } from '@/components/common/Icon'
import PlazaModelPricingTable from './PlazaModelPricingTable'

interface Props {
  group: ModelPlazaGroup

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlazaGroupSection(props: Props) {
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()
    const appStore = useAppStore()

    /** 高峰窗口描述(含倍率与服务器时区标注);分组未启用高峰为空串。 */
    const peakWindow = computed(() => {
      if (!hasPeakRate(props.group)) return ''
      return formatPeakRateWindow(
        props.group,
        serverTimezoneLabel(appStore.cachedPublicSettings?.server_utc_offset)
      )
    })

    const peakNote = computed(() => {
      if (!peakWindow.value) return ''
      return t('modelPlaza.detail.peakNote', {
        window: peakWindow.value,
        multiplier: props.group.peak_rate_multiplier
      })
    })

    /**
     * 分组关闭了长上下文阶梯、但组内有模型官方带阶梯时提示:实付列只展示基础档,
     * 官方阶梯仅供参考。字段缺失(旧后端)不提示。
     */
    const longContextNote = computed(() => {
      if (props.group.long_context_pricing_enabled !== false) return ''
      const hasOfficialLadder = props.group.models.some(
        (m) => (m.official_pricing?.intervals?.length ?? 0) > 1
      )
      return hasOfficialLadder ? t('modelPlaza.detail.longContextDisabledNote') : ''
    })

    return { t, peakNote, longContextNote, peakWindow }
  }, props)
  const { t, peakNote, longContextNote, peakWindow } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <section className={cls("glass-surface overflow-hidden border shadow-card", [platformBorderStrongClass(props.group.platform)], props.className)}>
              <header className="border-b border-[var(--surface-edge)] px-4 py-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <GroupBadge name={props.group.name}
                    platform={props.group.platform as GroupPlatform}
                    subscriptionType={(props.group.subscription_type || 'standard') as SubscriptionType}
                    rateMultiplier={props.group.rate_multiplier}
                    userRateMultiplier={props.group.user_rate_multiplier ?? null}
                    peakRateEnabled={props.group.peak_rate_enabled}
                    peakStart={props.group.peak_start}
                    peakEnd={props.group.peak_end}
                    peakRateMultiplier={props.group.peak_rate_multiplier}
                    alwaysShowRate />
                  {props.group.is_exclusive ? <span className="inline-flex items-center gap-1 rounded-md bg-purple-50/[0.15] px-1.5 py-0.5 text-[11px] font-medium text-purple-600 dark:bg-purple-900/20 dark:text-purple-400">
                      <Icon className="h-3 w-3" name="shield" size="xs" />
                      {" "}
                      {t('modelPlaza.badges.exclusive')}
                    </span> : null}
                  {props.group.subscription_type === 'subscription' ? <span className="inline-flex items-center rounded-md bg-violet-50/[0.15] px-1.5 py-0.5 text-[11px] font-medium text-violet-600 dark:bg-violet-900/20 dark:text-violet-400">{t('modelPlaza.badges.subscription')}</span> : null}
                </div>
                {props.group.description ? <p className="mt-1.5 text-[13px] surface-muted">{props.group.description}</p> : null}
                {peakNote.value ? <p className="mt-1 inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400"><Icon className="h-3 w-3" name="clock" size="xs" />{" "}{peakNote.value}</p> : null}
                {longContextNote.value ? <p className="mt-1 flex items-center gap-1 text-xs surface-muted"><Icon className="h-3 w-3" name="infoCircle" size="xs" />{" "}{longContextNote.value}</p> : null}
              </header>
              <div>
                {props.group.models.length > 0 ? <PlazaModelPricingTable models={props.group.models}
                    platform={props.group.platform}
                    rateMultiplier={props.group.rate_multiplier}
                    userRateMultiplier={props.group.user_rate_multiplier ?? null}
                    imageRateIndependent={props.group.image_rate_independent}
                    imageRateMultiplier={props.group.image_rate_multiplier}
                    videoRateIndependent={props.group.video_rate_independent}
                    videoRateMultiplier={props.group.video_rate_multiplier}
                    peakWindow={peakWindow.value}
                    peakRateMultiplier={props.group.peak_rate_multiplier}
                    onOpen={($event: any) => $emit('open', $event)} /> : <p className="px-4 py-3 text-center text-[13px] surface-muted">{t('modelPlaza.detail.noModels')}</p>}
              </div>
            </section>
    </>
  )
}
