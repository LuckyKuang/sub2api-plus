// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/features/prompt-audit/components/PolicyPanel.vue
import { useSetup, ref, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { PromptAuditDraft, PromptAuditGroup } from '../types'
import { cloneData, SCANNER_CATALOG } from '../viewModel'

interface Props { draft: PromptAuditDraft; groups: PromptAuditGroup[] 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PolicyPanel(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const groupSearch = ref('')

    const filteredGroups = computed(() => {
      const query = groupSearch.value.trim().toLowerCase()
      if (!query) return props.groups
      return props.groups.filter((group) => `${group.name} ${group.id} ${group.platform}`.toLowerCase().includes(query))
    })
    const knownGroupIds = computed(() => new Set(props.groups.map((group) => group.id)))
    const missingGroupIds = computed(() => props.draft.group_ids.filter((id) => !knownGroupIds.value.has(id)))

    function patch(value: Partial<PromptAuditDraft>) {
      emit('update:draft', { ...cloneData(props.draft), ...value })
    }
    function toggleGroup(id: number) {
      const selected = new Set(props.draft.group_ids)
      if (selected.has(id)) selected.delete(id)
      else selected.add(id)
      patch({ group_ids: [...selected].sort((a, b) => a - b) })
    }
    function toggleScanner(id: string) {
      const selected = new Set(props.draft.scanners)
      if (selected.has(id)) selected.delete(id)
      else selected.add(id)
      patch({ scanners: SCANNER_CATALOG.map((item) => item.id).filter((item) => selected.has(item)) })
    }
    function scannerLabel(id: string): string {
      return t(`admin.promptAudit.scanners.${id}`)
    }

    return { t, patch, toggleGroup, scannerLabel, toggleScanner, groupSearch, filteredGroups, missingGroupIds }
  }, props)
  const { t, patch, toggleGroup, scannerLabel, toggleScanner, groupSearch, filteredGroups, missingGroupIds } = $s
  return (
    <>
      <section className={cls("py-6", props.className)} aria-labelledby="prompt-policy-title">
              <div>
                <h2 className="text-base font-semibold text-gray-950 dark:text-white" id="prompt-policy-title">{t('admin.promptAudit.policy.title')}</h2>
                <p className="mt-1 text-sm surface-muted">{t('admin.promptAudit.policy.description')}</p>
              </div>
              <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.45fr)]">
                <div className="min-w-0 rounded-lg border border-[var(--surface-edge)] p-4 sm:p-5">
                  <fieldset className="min-w-0">
                    <legend className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.policy.scope')}</legend>
                    <div className="mt-3 flex flex-wrap gap-5 text-sm surface-muted">
                      <label className="flex items-center gap-2">
                        <input type="radio"
                          name="prompt-audit-scope"
                          checked={props.draft.all_groups}
                          onChange={($event: any) => patch({ all_groups: true, group_ids: [] })} />
                        {" "}
                        {t('admin.promptAudit.policy.allGroups')}
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="radio"
                          name="prompt-audit-scope"
                          checked={!props.draft.all_groups}
                          onChange={($event: any) => patch({ all_groups: false })} />
                        {" "}
                        {t('admin.promptAudit.policy.selectedGroups')}
                      </label>
                    </div>
                  </fieldset>
                  {!props.draft.all_groups ? <div className="mt-4">
                      <label className="block text-sm surface-muted">
                        <span>{t('admin.promptAudit.policy.searchGroups')}</span>
                        <input className="input mt-1.5 w-full"
                          type="search"
                          aria-label={t('admin.promptAudit.policy.searchGroups')}
                          value={groupSearch.value ?? ''}
                          onChange={($event: any) => { groupSearch.value = $event.target.value }} />
                      </label>
                      <div className="mt-3 max-h-52 overflow-y-auto rounded-lg border border-[var(--surface-edge)] p-2">
                        {vFor(filteredGroups.value, (group) => (<label className="flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-md px-2 py-2 text-sm hover:surface-hover sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                            key={group.id}>
                            <span className="flex min-w-0 items-start gap-2 text-gray-800 dark:text-dark-100">
                              <input className="shrink-0"
                                type="checkbox"
                                checked={props.draft.group_ids.includes(group.id)}
                                onChange={($event: any) => toggleGroup(group.id)} />
                              <span className="min-w-0 [overflow-wrap:anywhere]">{group.name}</span>
                            </span>
                            <span className="text-xs surface-muted">{group.platform}{" · "}{group.status}</span>
                          </label>))}
                        {filteredGroups.value.length === 0 ? <p className="px-2 py-4 text-center text-sm surface-muted">{t('admin.promptAudit.policy.noGroups')}</p> : null}
                      </div>
                      {missingGroupIds.value.length ? <div className="mt-3 rounded-lg bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{t('admin.promptAudit.policy.missingGroups')}{": "}{missingGroupIds.value.join(', ')}</div> : null}
                      <p className="mt-2 text-xs surface-muted">{t('admin.promptAudit.policy.selectedCount', { count: props.draft.group_ids.length })}</p>
                    </div> : null}
                  <fieldset className="mt-5 min-w-0 border-t border-[var(--surface-edge)] pt-5">
                    <legend className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.promptAudit.policy.scanners')}</legend>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {vFor(SCANNER_CATALOG, (scanner) => (<label className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:surface-hover surface-muted" key={scanner.id}>
                          <input type="checkbox"
                            checked={props.draft.scanners.includes(scanner.id)}
                            aria-label={scannerLabel(scanner.id)}
                            onChange={($event: any) => toggleScanner(scanner.id)} />
                          <span>{scannerLabel(scanner.id)}</span>
                        </label>))}
                    </div>
                  </fieldset>
                </div>
                <div className="min-w-0 space-y-4 rounded-lg border border-[var(--surface-edge)] p-4 sm:p-5">
                  <label className="block text-sm surface-muted">
                    <span>{t('admin.promptAudit.policy.workerCount')}</span>
                    <input className="input mt-1.5 w-full"
                      value={props.draft.worker_count}
                      type="number"
                      min="1"
                      max="32"
                      aria-label={t('admin.promptAudit.policy.workerCount')}
                      onInput={($event: any) => patch({ worker_count: Number(($event.target as HTMLInputElement).value) })} />
                  </label>
                  <label className="block text-sm surface-muted">
                    <span>{t('admin.promptAudit.policy.queueCapacity')}</span>
                    <input className="input mt-1.5 w-full"
                      value={props.draft.queue_capacity}
                      type="number"
                      min="1"
                      max="100000"
                      aria-label={t('admin.promptAudit.policy.queueCapacity')}
                      onInput={($event: any) => patch({ queue_capacity: Number(($event.target as HTMLInputElement).value) })} />
                  </label>
                  <div className="rounded-lg surface-inset px-4 py-3 text-sm surface-muted">
                    <p className="font-medium text-gray-800 dark:text-dark-100">{t('admin.promptAudit.policy.strategy')}</p>
                    <p className="mt-1">{"priority · "}{t('admin.promptAudit.policy.strategyHint')}</p>
                  </div>
                </div>
              </div>
            </section>
    </>
  )
}
