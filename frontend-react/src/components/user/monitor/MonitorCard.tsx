// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/monitor/MonitorCard.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { UserMonitorView } from '@/api/channelMonitor'
import {
  useChannelMonitorFormat,
  providerGradient,
} from '@/composables/useChannelMonitorFormat'
import { isChannelMonitorQuotaVisible } from '@/utils/featureFlags'
import ProviderIcon from './ProviderIcon'
import MonitorMetricPair from './MonitorMetricPair'
import MonitorQuotaView from '@/components/common/MonitorQuotaView'
import MonitorAvailabilityRow from './MonitorAvailabilityRow'
import MonitorTimeline from './MonitorTimeline'

interface Props {
  item: UserMonitorView
  window: '7d' | '15d' | '30d'
  availabilityValue: number | null
  countdownSeconds: number

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorCard(props: Props) {
  const $s = useSetup((props: Props) => {


    // 图标配色与 utils/platformColors.ts 的平台色对齐（新 4 家 + ollama_cloud）。
    const PROVIDER_TINT: Record<string, string> = {
      openai: 'text-emerald-600 dark:text-emerald-300',
      anthropic: 'text-orange-600 dark:text-orange-300',
      gemini: 'text-sky-600 dark:text-sky-300',
      grok: 'text-zinc-700 dark:text-zinc-200',
      antigravity: 'text-purple-600 dark:text-purple-300',
      kimi: 'text-pink-600 dark:text-pink-300',
      zhipu: 'text-indigo-600 dark:text-indigo-300',
      deepseek: 'text-teal-600 dark:text-teal-300',
      opencode_go: 'text-amber-700 dark:text-amber-300',
      ollama_cloud: 'text-stone-600 dark:text-stone-300',
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const {
      statusLabel,
      statusBadgeClass,
      providerLabel,
      providerBadgeClass,
      formatLatency,
      formatMonitorModel,
    } = useChannelMonitorFormat()

    const providerTintClass = computed(() =>
      PROVIDER_TINT[props.item.provider] ?? 'surface-muted'
    )

    const quotaVisible = computed(
      () => isChannelMonitorQuotaVisible() && !!props.item.latest_quota
    )

    const availabilityLabel = computed(() => {
      const win = t(`channelStatus.windowTab.${props.window}`)
      return `${t('monitorCommon.availabilityPrefix')} · ${win}`
    })

    const extraModelsCountLabel = computed(() => {
      const count = props.item.extra_models?.length ?? 0
      if (count === 0) return undefined
      return t('monitorCommon.extraModelsCount', { n: count })
    })

    return { emit, providerBadgeClass, providerLabel, formatMonitorModel, statusBadgeClass, statusLabel, t, formatLatency, providerTintClass, quotaVisible, availabilityLabel, extraModelsCountLabel }
  }, props)
  const { emit, providerBadgeClass, providerLabel, formatMonitorModel, statusBadgeClass, statusLabel, t, formatLatency, providerTintClass, quotaVisible, availabilityLabel, extraModelsCountLabel } = $s
  return (
    <>
      <button className={cls("glass-surface group text-left p-5 min-h-[280px] w-full border border-[var(--surface-edge)] shadow-card hover:-translate-y-0.5 hover:shadow-card-hover hover:border-primary-300 dark:hover:border-primary-500/40 transition-all duration-200 ease-out flex flex-col", props.className)}
              type="button"
              onClick={($event: any) => emit('click')}>
              <div className="flex items-start gap-3">
                <span className={cls("w-9 h-9 rounded-lg ring-1 ring-black/5 dark:ring-white/10 grid place-items-center flex-shrink-0", [providerGradient(props.item.provider), providerTintClass.value])}><ProviderIcon provider={props.item.provider} size={20} /></span>
                <div className="flex-1 min-w-0">
                  <div className="text-base font-semibold truncate text-gray-900 dark:text-gray-100">{props.item.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                    <span className={cls("inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium flex-shrink-0", providerBadgeClass(props.item.provider))}>{providerLabel(props.item.provider)}</span>
                    <span className="font-mono text-xs truncate surface-muted">{formatMonitorModel(props.item.primary_model)}</span>
                    {props.item.group_name ? <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium surface-inset flex-shrink-0 surface-muted">{props.item.group_name}</span> : null}
                  </div>
                </div>
                <span className={cls("px-2.5 py-1 rounded-md text-xs font-semibold flex-shrink-0", statusBadgeClass(props.item.primary_status))}>{statusLabel(props.item.primary_status)}</span>
              </div>
              <p className="mt-3 text-xs surface-muted" title={t('monitorCommon.timingHint')}>
                {t('monitorCommon.firstText')}
                {" "}
                {formatLatency(props.item.primary_first_text_ms)}
                {" ms · "}
                {t('monitorCommon.firstByte')}
                {" "}
                {formatLatency(props.item.primary_first_byte_ms)}
                {" ms"}
              </p>
              <MonitorMetricPair primaryIcon="bolt"
                primaryLabel={t('usage.latencyDuration')}
                primaryValue={formatLatency(props.item.primary_latency_ms)}
                primaryUnit="ms"
                secondaryIcon="globe"
                secondaryLabel={t('monitorCommon.endpointPing')}
                secondaryValue={formatLatency(props.item.primary_ping_latency_ms)}
                secondaryUnit="ms" />
              {quotaVisible.value ? <MonitorQuotaView className="mt-2" snapshot={props.item.latest_quota} /> : null}
              <div className="mt-4 border-t border-[var(--surface-edge)]"></div>
              <MonitorAvailabilityRow windowLabel={availabilityLabel.value} value={props.availabilityValue} samplesLabel={extraModelsCountLabel.value} />
              <MonitorTimeline buckets={props.item.timeline} countdownSeconds={props.countdownSeconds} />
            </button>
    </>
  )
}
