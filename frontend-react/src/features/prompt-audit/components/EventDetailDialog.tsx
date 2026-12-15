// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/features/prompt-audit/components/EventDetailDialog.vue
import { useSetup, ref, watch, useI18n, sty, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { PromptAuditEvent, PromptIssueSummary } from '../types'
import { SCANNER_CATALOG } from '../viewModel'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props { show: boolean; event: PromptAuditEvent | null; loading: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function EventDetailDialog(props: Props) {
  const $s = useSetup((props: Props) => {
    const { t } = useI18n()
    const tabs = ['summary', 'risks', 'technical'] as const
    const activeTab = ref<(typeof tabs)[number]>('summary')
    watch(() => props.event?.id, () => { activeTab.value = 'summary' })

    function tabId(tab: (typeof tabs)[number]): string {
      return `prompt-audit-event-tab-${tab}`
    }
    function panelId(tab: (typeof tabs)[number]): string {
      return `prompt-audit-event-panel-${tab}`
    }
    function moveTab(offset: number) {
      const current = tabs.indexOf(activeTab.value)
      activeTab.value = tabs[(current + offset + tabs.length) % tabs.length]
      requestAnimationFrame(() => document.getElementById(tabId(activeTab.value))?.focus())
    }

    const DECISIONS = new Set(['pass', 'flag', 'critical'])
    const ACTIONS = new Set(['Allow', 'Warn', 'Block'])
    const RISK_LEVELS = new Set(['low', 'medium', 'high', 'critical'])

    function displayPrompt(event: PromptAuditEvent): string {
      return event.snapshot.full_prompt || event.snapshot.redacted_preview || '—'
    }

    function formatDecisionAction(decision: string, action: string): string {
      const decisionLabel = DECISIONS.has(decision) ? t(`admin.promptAudit.decisions.${decision}`) : decision
      const actionLabel = ACTIONS.has(action) ? t(`admin.promptAudit.actions.${action}`) : action
      return `${decisionLabel} · ${actionLabel}`
    }
    function translateCategory(category: string): string {
      return SCANNER_CATALOG.some((scanner) => scanner.id === category)
        ? t(`admin.promptAudit.scanners.${category}`)
        : category
    }
    function formatCategories(categories: string[]): string {
      if (!categories.length) return '—'
      return categories.map(translateCategory).join(', ')
    }
    function formatMode(mode: string): string {
      const key = `admin.promptAudit.mode.${mode}`
      const label = t(key)
      return label === key ? mode || '—' : label
    }
    function formatDuration(value?: number | null): string {
      if (value == null) return '—'
      if (value < 1000) return `${value} ms`
      return `${(value / 1000).toFixed(value < 10000 ? 2 : 1)} s`
    }
    function formatNumber(value: number): string {
      return new Intl.NumberFormat().format(value)
    }
    function translateEvidence(value: string): string {
      const byId = SCANNER_CATALOG.find((scanner) => scanner.id === value)
      if (byId) return t(`admin.promptAudit.scanners.${byId.id}`)
      const byLabel = SCANNER_CATALOG.find((scanner) => scanner.label === value)
      if (byLabel) return t(`admin.promptAudit.scanners.${byLabel.id}`)
      return value
    }
    function formatGuardReturn(event: PromptAuditEvent): string {
      const evidence: Record<string, string> = {}
      for (const [key, value] of Object.entries(event.scanner_evidence || {})) {
        evidence[key] = translateEvidence(value)
      }
      return JSON.stringify({
        decision: DECISIONS.has(event.decision) ? t(`admin.promptAudit.decisions.${event.decision}`) : event.decision,
        risk_level: RISK_LEVELS.has(event.risk_level) ? t(`admin.promptAudit.riskLevels.${event.risk_level}`) : event.risk_level,
        action: ACTIONS.has(event.action) ? t(`admin.promptAudit.actions.${event.action}`) : event.action,
        categories: event.categories.map(translateCategory),
        matched_scanners: event.matched_scanners.map(translateCategory),
        scanner_scores: event.scanner_scores,
        scanner_evidence: evidence,
        scanner_backend: event.scanner_backend,
        scanner_version: event.scanner_version,
        guard_endpoint_id: event.guard_endpoint_id,
        chunk_total: event.chunk_total,
        matched_chunk_index: event.matched_chunk_index ?? null,
        input_limit: event.input_limit ?? null,
        queue_delay_ms: event.queue_delay_ms ?? null,
        latency_ms: event.latency_ms,
      }, null, 2)
    }
    function issueTitle(issue: PromptIssueSummary): string {
      return translateCategory(issue.category || issue.scanner_id) || issue.title
    }
    function issueDescription(issue: PromptIssueSummary): string {
      const category = issue.category || issue.scanner_id
      const key = `admin.promptAudit.scannerDescriptions.${category}`
      const label = t(key)
      return label === key ? issue.description : label
    }
    function issueSeverity(issue: PromptIssueSummary): string {
      return RISK_LEVELS.has(issue.severity) ? t(`admin.promptAudit.riskLevels.${issue.severity}`) : issue.severity_label || issue.severity
    }
    function issueAction(issue: PromptIssueSummary): string {
      return ACTIONS.has(issue.action) ? t(`admin.promptAudit.actions.${issue.action}`) : issue.action_label || issue.action
    }

    return { t, tabs, tabId, panelId, moveTab, displayPrompt, formatDecisionAction, formatMode, formatNumber, formatCategories, formatGuardReturn, issueTitle, issueSeverity, issueAction, issueDescription, translateCategory, translateEvidence, formatDuration, activeTab }
  }, props)
  const { t, tabs, tabId, panelId, moveTab, displayPrompt, formatDecisionAction, formatMode, formatNumber, formatCategories, formatGuardReturn, issueTitle, issueSeverity, issueAction, issueDescription, translateCategory, translateEvidence, formatDuration, activeTab } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.promptAudit.events.detailTitle')}
              width="extra-wide"
              onClose={($event: any) => $emit('close')}>
              {props.loading ? <div className="py-12 text-center text-sm surface-muted" aria-busy="true">{t('common.loading')}</div> : props.event ? <div className="flex flex-col">
                  <div className="pb-3">
                    <div className="card-tabs" role="tablist">
                      {vFor(tabs, (tab) => (<button className="card-tab"
                          id={tabId(tab)}
                          type="button"
                          role="tab"
                          aria-selected={activeTab.value === tab}
                          aria-controls={panelId(tab)}
                          tabIndex={activeTab.value === tab ? 0 : -1}
                          onClick={($event: any) => activeTab.value = tab}
                          onKeyDown={($event: any) => { if ($event.key !== "ArrowLeft") return; $event.preventDefault(); moveTab(-1) }}
                          onKeyDown={($event: any) => { if ($event.key !== "ArrowRight") return; $event.preventDefault(); moveTab(1) }}
                          key={tab}>{t(`admin.promptAudit.events.tabs.${tab}`)}</button>))}
                    </div>
                  </div>
                  {props.event.snapshot.full_prompt_truncated ? <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200"
                      role="alert"
                      data-test="prompt-truncated-warning">{t('admin.promptAudit.events.promptTruncatedWarning')}</div> : null}
                  <div className="mt-5 h-[min(62vh,36rem)] overflow-y-auto" data-test="event-detail-tab-panel">
                    <div className="grid gap-5 lg:grid-cols-2"
                      id={panelId('summary')}
                      role="tabpanel"
                      aria-labelledby={tabId('summary')}
                      style={sty({ display: (activeTab.value === 'summary') ? undefined : 'none' })}>
                      <div>
                        <h4 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.events.promptFull')}</h4>
                        <pre className="mt-2 max-h-[min(46vh,26rem)] overflow-auto whitespace-pre-wrap break-words rounded-lg surface-inset p-4 text-sm surface-muted"
                          data-test="summary-prompt-full">{displayPrompt(props.event)}</pre>
                      </div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                        <dt className="text-gray-500">{t('admin.promptAudit.events.decision')}</dt>
                        <dd className="font-medium text-gray-900 dark:text-white">{formatDecisionAction(props.event.decision, props.event.action)}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.user')}</dt>
                        <dd>{props.event.snapshot.username || '—'}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.email')}</dt>
                        <dd>{props.event.snapshot.user_email || '—'}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.apiKey')}</dt>
                        <dd>{props.event.snapshot.api_key_name || '—'}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.clientIp')}</dt>
                        <dd className="font-mono">{props.event.snapshot.client_ip || '—'}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.group')}</dt>
                        <dd>{props.event.snapshot.group_name || '—'}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.model')}</dt>
                        <dd>{props.event.snapshot.model || '—'}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.executionMode')}</dt>
                        <dd>{formatMode(props.event.execution_mode)}</dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.promptSize')}</dt>
                        <dd>
                          {t('admin.promptAudit.events.promptSizeValue', { chars: formatNumber(props.event.snapshot.prompt_length), messages: formatNumber(props.event.snapshot.message_count) })}
                        </dd>
                        <dt className="text-gray-500">{t('admin.promptAudit.events.categories')}</dt>
                        <dd>{formatCategories(props.event.categories)}</dd>
                      </dl>
                    </div>
                    <div className="space-y-5"
                      id={panelId('risks')}
                      role="tabpanel"
                      aria-labelledby={tabId('risks')}
                      style={sty({ display: (activeTab.value === 'risks') ? undefined : 'none' })}>
                      <div className="grid gap-4 lg:grid-cols-2">
                        <section data-test="risk-prompt-preview">
                          <h4 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.events.promptFull')}</h4>
                          <p className="mt-1 text-xs surface-muted">{t('admin.promptAudit.events.promptFullHint')}</p>
                          <pre className="mt-2 h-[min(46vh,26rem)] overflow-auto whitespace-pre-wrap break-words rounded-lg surface-inset p-4 text-sm surface-muted"
                            data-test="risk-prompt-full">{displayPrompt(props.event)}</pre>
                        </section>
                        <section data-test="risk-guard-return">
                          <h4 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.events.guardReturn')}</h4>
                          <p className="mt-1 text-xs surface-muted">{t('admin.promptAudit.events.guardReturnHint')}</p>
                          <pre className="mt-2 h-[min(46vh,26rem)] overflow-auto whitespace-pre-wrap break-words rounded-lg surface-inset p-4 font-mono text-xs surface-muted">{formatGuardReturn(props.event)}</pre>
                        </section>
                      </div>
                      <div className="space-y-3">
                        <h4 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.events.riskSummaries')}</h4>
                        {vFor(props.event.issue_summaries, (issue) => (<article className="rounded-lg border border-red-400 p-4" data-test="risk-issue" key={`${issue.scanner_id}-${issue.code}`}>
                            <div className="flex flex-wrap items-center gap-2">
                              <h5 className="font-medium text-gray-900 dark:text-white">{issueTitle(issue)}</h5>
                              <span className="text-xs text-red-600 dark:text-red-300">{issueSeverity(issue)}{" · "}{issueAction(issue)}</span>
                            </div>
                            <p className="mt-1 text-sm surface-muted">{issueDescription(issue)}</p>
                            <dl className="mt-2 grid gap-1 text-xs surface-muted sm:grid-cols-2">
                              <div>
                                <dt className="inline text-gray-400">{t('admin.promptAudit.events.categories')}{" · "}</dt>
                                <dd className="inline">{translateCategory(issue.category || issue.scanner_id)}</dd>
                              </div>
                              <div>
                                <dt className="inline text-gray-400">{t('admin.promptAudit.events.score')}{" · "}</dt>
                                <dd className="inline">{issue.score}</dd>
                              </div>
                              <div className="sm:col-span-2">
                                <dt className="inline text-gray-400">{t('admin.promptAudit.events.evidence')}{" · "}</dt>
                                <dd className="inline break-words">{issue.evidence ? translateEvidence(issue.evidence) : '—'}</dd>
                              </div>
                            </dl>
                          </article>))}
                        {props.event.issue_summaries.length === 0 ? <p className="py-6 text-center text-sm surface-muted">{t('admin.promptAudit.events.noRisks')}</p> : null}
                      </div>
                    </div>
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm"
                      id={panelId('technical')}
                      role="tabpanel"
                      aria-labelledby={tabId('technical')}
                      style={sty({ display: (activeTab.value === 'technical') ? undefined : 'none' })}>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.requestId')}</dt>
                      <dd className="break-all font-mono">{props.event.snapshot.request_id || '—'}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.promptHash')}</dt>
                      <dd className="break-all font-mono">{props.event.snapshot.prompt_hash}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.scanner')}</dt>
                      <dd>{props.event.scanner_backend}{" · "}{props.event.scanner_version}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.policy')}</dt>
                      <dd>{props.event.policy_id}{" · v"}{props.event.policy_version}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.guardEndpoint')}</dt>
                      <dd>{props.event.guard_endpoint_id}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.config')}</dt>
                      <dd>v{props.event.config_version}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.chunks')}</dt>
                      <dd>{props.event.chunk_total}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.matchedChunk')}</dt>
                      <dd>{props.event.matched_chunk_index ?? '—'}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.inputLimit')}</dt>
                      <dd>{props.event.input_limit == null ? '—' : formatNumber(props.event.input_limit)}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.queueDelay')}</dt>
                      <dd>{formatDuration(props.event.queue_delay_ms)}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.latency')}</dt>
                      <dd>{formatDuration(props.event.latency_ms)}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.executionMode')}</dt>
                      <dd>{formatMode(props.event.execution_mode)}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.clientIp')}</dt>
                      <dd className="font-mono">{props.event.snapshot.client_ip || '—'}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.promptSize')}</dt>
                      <dd>
                        {t('admin.promptAudit.events.promptSizeValue', { chars: formatNumber(props.event.snapshot.prompt_length), messages: formatNumber(props.event.snapshot.message_count) })}
                      </dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.contentStatus')}</dt>
                      <dd>
                        {props.event.snapshot.full_prompt_truncated ? t('admin.promptAudit.events.contentTruncated') : t('admin.promptAudit.events.contentComplete')}
                      </dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.stage')}</dt>
                      <dd>{props.event.snapshot.stage || 'http'}</dd>
                      <dt className="text-gray-500">{t('admin.promptAudit.events.technical.protocol')}</dt>
                      <dd>{props.event.snapshot.protocol}{" · "}{props.event.snapshot.endpoint}</dd>
                    </dl>
                  </div>
                </div> : null}
            </BaseDialog>
    </>
  )
}
