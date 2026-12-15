/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsOpenAITokenStatsCard.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useMediaQuery } from '@/lib/vueCompatServices'
import opsAPI, { type OpsOpenAITokenStatsResponse, type OpsOpenAITokenStatsTimeRange } from '@/api/admin/ops'
import { formatNumber } from '@/utils/format'
import { formatTokenShare } from '@/utils/tokenShare'
import { Select } from '@/components/common/Select'
import { EmptyState } from '@/components/common/primitives'
import { Pagination } from '@/components/common/Pagination'

type ViewMode = 'topn' | 'pagination'

interface Props {
  platformFilter?: string
  groupIdFilter?: number | null
  refreshToken: number

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsOpenAITokenStatsCard(rawProps: Props) {
  const props = withDefaults(rawProps, {
  platformFilter: '',
  groupIdFilter: null
})
  const $s = useSetup((props: Props) => {


    interface Props {
      platformFilter?: string
      groupIdFilter?: number | null
      refreshToken: number
    }

    const { t } = useI18n()

    // 与 DataTable 一致：< 768px 切换为卡片视图，避免宽表在移动端被截断。
    const isDesktopViewport = useMediaQuery('(min-width: 768px)')

    const loading = ref(false)
    const errorMessage = ref('')
    const response = ref<OpsOpenAITokenStatsResponse | null>(null)

    const timeRange = ref<OpsOpenAITokenStatsTimeRange>('30d')
    const viewMode = ref<ViewMode>('topn')
    const topN = ref<number>(20)
    const page = ref<number>(1)
    const pageSize = ref<number>(20)

    const items = computed(() => response.value?.items ?? [])
    const total = computed(() => response.value?.total ?? 0)
    const totalOutputTokens = computed(() => response.value?.total_output_tokens ?? 0)
    const totalPages = computed(() => {
      if (viewMode.value !== 'pagination') return 1
      const size = pageSize.value > 0 ? pageSize.value : 20
      return Math.max(1, Math.ceil(total.value / size))
    })

    const timeRangeOptions = computed(() => [
      { value: '30m', label: t('admin.ops.timeRange.30m') },
      { value: '1h', label: t('admin.ops.timeRange.1h') },
      { value: '1d', label: t('admin.ops.timeRange.1d') },
      { value: '15d', label: t('admin.ops.timeRange.15d') },
      { value: '30d', label: t('admin.ops.timeRange.30d') }
    ])

    const viewModeOptions = computed(() => [
      { value: 'topn', label: t('admin.ops.openaiTokenStats.viewModeTopN') },
      { value: 'pagination', label: t('admin.ops.openaiTokenStats.viewModePagination') }
    ])

    const topNOptions = computed(() => [
      { value: 10, label: 'Top 10' },
      { value: 20, label: 'Top 20' },
      { value: 50, label: 'Top 50' },
      { value: 100, label: 'Top 100' }
    ])

    function formatRate(v?: number | null): string {
      if (typeof v !== 'number' || !Number.isFinite(v)) return '-'
      return v.toFixed(2)
    }

    function formatInt(v?: number | null): string {
      if (typeof v !== 'number' || !Number.isFinite(v)) return '-'
      return formatNumber(Math.round(v))
    }

    function outputTokenShare(v?: number | null): string | null {
      return formatTokenShare(v, totalOutputTokens.value)
    }

    function buildParams() {
      const params: Record<string, any> = {
        time_range: timeRange.value,
        platform: props.platformFilter || undefined,
        group_id: typeof props.groupIdFilter === 'number' && props.groupIdFilter > 0 ? props.groupIdFilter : undefined
      }

      if (viewMode.value === 'topn') {
        params.top_n = topN.value
      } else {
        params.page = page.value
        params.page_size = pageSize.value
      }
      return params
    }

    async function loadData() {
      loading.value = true
      errorMessage.value = ''
      try {
        response.value = await opsAPI.getOpenAITokenStats(buildParams())
        // 防御：若 total 变化导致当前页超出最大页，则回退到末页并重新拉取一次。
        if (viewMode.value === 'pagination' && page.value > totalPages.value) {
          page.value = totalPages.value
          response.value = await opsAPI.getOpenAITokenStats(buildParams())
        }
      } catch (err: any) {
        console.error('[OpsOpenAITokenStatsCard] Failed to load data', err)
        response.value = null
        errorMessage.value = err?.message || t('admin.ops.openaiTokenStats.failedToLoad')
      } finally {
        loading.value = false
      }
    }

    watch(
      () => ({
        timeRange: timeRange.value,
        viewMode: viewMode.value,
        topN: topN.value,
        page: page.value,
        pageSize: pageSize.value,
        platform: props.platformFilter,
        groupId: props.groupIdFilter,
        refreshToken: props.refreshToken
      }),
      (next, prev) => {
        // 避免“筛选变化 -> 重置页码 -> 触发两次请求”：
        // 先只重置页码，等待下一次 watch（仅 page 变化）再发起请求。
        const filtersChanged = !prev ||
          next.timeRange !== prev.timeRange ||
          next.viewMode !== prev.viewMode ||
          next.pageSize !== prev.pageSize ||
          next.platform !== prev.platform ||
          next.groupId !== prev.groupId

        if (next.viewMode === 'pagination' && filtersChanged && next.page !== 1) {
          page.value = 1
          return
        }

        void loadData()
      },
      { immediate: true }
    )

    return { t, formatInt, formatRate, outputTokenShare, isDesktopViewport, timeRangeOptions, timeRange, viewModeOptions, viewMode, topNOptions, topN, errorMessage, loading, items, total, page, pageSize }
  }, props)
  const { t, formatInt, formatRate, outputTokenShare, isDesktopViewport, timeRangeOptions, timeRange, viewModeOptions, viewMode, topNOptions, topN, errorMessage, loading, items, total, page, pageSize } = $s
  return (
    <>
      <section className={cls("card p-4 md:p-5", props.className)}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('admin.ops.openaiTokenStats.title')}</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-36">
                    <Select options={timeRangeOptions.value} value={timeRange.value} onChange={(v: any) => { timeRange.value = v }} />
                  </div>
                  <div className="w-36">
                    <Select options={viewModeOptions.value} value={viewMode.value} onChange={(v: any) => { viewMode.value = v }} />
                  </div>
                  {viewMode.value === 'topn' ? <div className="w-32">
                      <Select options={topNOptions.value} value={topN.value} onChange={(v: any) => { topN.value = v }} />
                    </div> : null}
                </div>
              </div>
              {errorMessage.value ? <div className="mb-4 rounded-lg bg-red-50/[0.15] px-3 py-2 text-xs text-red-600 dark:bg-red-900/20 dark:text-red-400">{errorMessage.value}</div> : null}
              {loading.value ? <div className="py-8 text-center text-sm surface-muted">{t('admin.ops.loadingText')}</div> : items.value.length === 0 ? <EmptyState title={t('common.noData')} description={t('admin.ops.openaiTokenStats.empty')} /> : <div className="space-y-3">
                  <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                    <div className="record-table-scroll max-h-[420px] overflow-auto">
                      {!isDesktopViewport ? <div className="divide-y divide-[var(--surface-edge)]">
                          {vFor(items.value, (row) => (<div className="space-y-2 p-3" key={row.model}>
                              <div className="break-all text-xs font-medium text-gray-900 dark:text-gray-100">{row.model}</div>
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="surface-muted">{t('admin.ops.openaiTokenStats.table.requestCount')}</span>
                                  <span className="surface-muted">{formatInt(row.request_count)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="surface-muted">{t('admin.ops.openaiTokenStats.table.avgTokensPerSec')}</span>
                                  <span className="surface-muted">{formatRate(row.avg_tokens_per_sec)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="surface-muted">{t('admin.ops.openaiTokenStats.table.avgFirstTokenMs')}</span>
                                  <span className="surface-muted">{formatRate(row.avg_first_token_ms)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="surface-muted">{t('admin.ops.openaiTokenStats.table.totalOutputTokens')}</span>
                                  <span className="surface-muted">
                                    {formatInt(row.total_output_tokens)}
                                    {" "}
                                    {outputTokenShare(row.total_output_tokens) ? <span className="surface-muted">({outputTokenShare(row.total_output_tokens)})</span> : null}
                                  </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="surface-muted">{t('admin.ops.openaiTokenStats.table.avgDurationMs')}</span>
                                  <span className="surface-muted">{formatInt(row.avg_duration_ms)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="surface-muted">{t('admin.ops.openaiTokenStats.table.requestsWithFirstToken')}</span>
                                  <span className="surface-muted">{formatInt(row.requests_with_first_token)}</span>
                                </div>
                              </div>
                            </div>))}
                        </div> : <table className="record-table record-table-compact min-w-full text-left text-xs md:text-sm">
                          <thead className="sticky top-0 z-10">
                            <tr className="border-b border-[var(--surface-edge)] surface-muted">
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.model')}</th>
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.requestCount')}</th>
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.avgTokensPerSec')}</th>
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.avgFirstTokenMs')}</th>
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.totalOutputTokens')}</th>
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.avgDurationMs')}</th>
                              <th className="px-2 py-2 font-semibold">{t('admin.ops.openaiTokenStats.table.requestsWithFirstToken')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {vFor(items.value, (row) => (<tr className="border-b border-[var(--surface-edge)] last:border-b-0 tabular-nums surface-muted" key={row.model}>
                                <td className="px-2 py-2 font-medium">{row.model}</td>
                                <td className="px-2 py-2">{formatInt(row.request_count)}</td>
                                <td className="px-2 py-2">{formatRate(row.avg_tokens_per_sec)}</td>
                                <td className="px-2 py-2">{formatRate(row.avg_first_token_ms)}</td>
                                <td className="px-2 py-2">
                                  {formatInt(row.total_output_tokens)}
                                  {" "}
                                  {outputTokenShare(row.total_output_tokens) ? <span className="text-xs surface-muted">({outputTokenShare(row.total_output_tokens)})</span> : null}
                                </td>
                                <td className="px-2 py-2">{formatInt(row.avg_duration_ms)}</td>
                                <td className="px-2 py-2">{formatInt(row.requests_with_first_token)}</td>
                              </tr>))}
                          </tbody>
                        </table>}
                    </div>
                  </div>
                  {viewMode.value === 'topn' ? <div className="mt-3 text-xs surface-muted">{t('admin.ops.openaiTokenStats.totalModels', { total: total.value })}</div> : <Pagination embedded
                      total={total.value}
                      page={page.value}
                      pageSize={pageSize.value}
                      disabled={loading.value}
                      onPageChange={value => (page.value = value)}
                      onUpdatePageSize={value => (pageSize.value = value)} />}
                </div>}
            </section>
    </>
  )
}
