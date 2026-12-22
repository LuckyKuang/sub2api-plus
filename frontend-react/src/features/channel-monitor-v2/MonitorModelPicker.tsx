/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks */
import './MonitorModelPicker.css'// Ported 1:1 from frontend/src/features/channel-monitor-v2/MonitorModelPicker.vue
import { useSetup, ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import { Fragment, useEffect } from 'react'
import { Portal } from '@/components/common/overlay'
import { parseModelIds } from './monitorModelSettings'
import { Icon } from '@/components/common/Icon'

interface Props {
  open: boolean
  anchor: HTMLElement | null
  title: string
  candidates: Array<{ model: string; source: 'preset' | 'observed' | 'configured' | 'excluded' }>
  unavailable: string[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorModelPicker(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const panel = ref<HTMLDivElement | null>(null)
    const mode = ref<'catalog' | 'bulk'>('catalog')
    const query = ref('')
    const bulk = ref('')
    const selected = ref<string[]>([])
    const position = ref({ left: '16px', top: '16px' })
    let resizeObserver: ResizeObserver | undefined
    const available = computed(() => props.candidates.filter(item => !props.unavailable.includes(item.model)))
    const filtered = computed(() => available.value.filter(item => item.model.toLowerCase().includes(query.value.trim().toLowerCase())))
    const pending = computed(() => (mode.value === 'bulk' ? parseModelIds(bulk.value) : selected.value).filter(model => !props.unavailable.includes(model)))
    function toggle(model: string) {
      selected.value = selected.value.includes(model) ? selected.value.filter(value => value !== model) : [...selected.value, model]
    }
    function close() { emit('close') }
    function apply() { if (pending.value.length) { emit('apply', [...pending.value]); close() } }
    function reposition() {
      if (!props.open || !panel.value || !props.anchor) return
      const anchor = props.anchor.getBoundingClientRect()
      const rect = panel.value.getBoundingClientRect()
      const left = Math.max(16, Math.min(anchor.right - rect.width, window.innerWidth - rect.width - 16))
      const preferredTop = anchor.bottom + 8 + rect.height <= window.innerHeight - 16 ? anchor.bottom + 8 : anchor.top - rect.height - 8
      const top = Math.max(16, Math.min(preferredTop, window.innerHeight - rect.height - 16))
      const next = { left: `${left}px`, top: `${top}px` }
      if (next.left !== position.value.left || next.top !== position.value.top) position.value = next
    }
    function outside(event: PointerEvent) {
      if (props.open && event.target instanceof Node && !panel.value?.contains(event.target) && !props.anchor?.contains(event.target)) close()
    }
    watch(() => props.open, async open => {
      if (!open) return
      mode.value = 'catalog'; query.value = ''; bulk.value = ''; selected.value = []
      await nextTick(); reposition()
    })
    watch([mode, () => filtered.value.length], async () => { await nextTick(); reposition() })
    watch(panel, element => {
      resizeObserver?.disconnect()
      if (!element || typeof ResizeObserver === 'undefined') return
      resizeObserver = new ResizeObserver(reposition)
      resizeObserver.observe(element)
    })
    onMounted(() => {
      document.addEventListener('pointerdown', outside, true)
      window.addEventListener('resize', reposition)
      window.addEventListener('scroll', reposition, true)
    })
    onBeforeUnmount(() => {
      resizeObserver?.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    })

    return { t, close, toggle, apply, panel, position, mode, query, filtered, selected, bulk, pending }
  }, props)
  const { t, close, toggle, apply, panel, position, mode, query, filtered, selected, bulk, pending } = $s
  useEffect(() => {
    if (!props.open) { props.anchor?.focus(); return }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { close(); return }
      if (event.key !== 'Tab' || !panel.value) return
      const focusable = [...panel.value.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
      const first = focusable[0]; const last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [props.open, props.anchor, close])
  useEffect(() => {
    if (!props.open || !panel.value || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => window.dispatchEvent(new Event('resize')))
    observer.observe(panel.value)
    return () => observer.disconnect()
  }, [props.open])
  return (
    <>
      <Portal>{props.open ? <div className="monitor-model-picker card"
                  role="dialog"
                  aria-modal="true"
                  aria-label={props.title}
                  tabIndex={-1}
                  data-testid="model-picker"
                  style={sty(position.value)}
                  ref={el => { if (el) panel.value = el }}>
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-sm font-semibold">{props.title}</h4>
                    <button className="btn btn-ghost btn-sm" type="button" aria-label={t('common.close')} onClick={close}><Icon name="x" size="sm" /></button>
                  </div>
                  <div className="tabs mt-3" role="group" aria-label={t('channelMonitorV2.settings.picker.inputMode')}>
                    <button className={cls("tab", mode.value === 'catalog' && 'tab-active')}
                      type="button"
                      aria-pressed={mode.value === 'catalog'}
                      onClick={() => mode.value = 'catalog'}>{t('channelMonitorV2.settings.picker.candidates')}</button>
                    <button className={cls("tab", mode.value === 'bulk' && 'tab-active')}
                      type="button"
                      aria-pressed={mode.value === 'bulk'}
                      onClick={() => mode.value = 'bulk'}>{t('channelMonitorV2.settings.picker.bulk')}</button>
                  </div>
                  {mode.value === 'catalog' ? <Fragment><input className="input mt-3"
                        type="search"
                        aria-label={t('channelMonitorV2.settings.picker.search')}
                        placeholder={t('channelMonitorV2.settings.picker.search')}
                        value={query.value ?? ''}
                        onChange={($event: any) => { query.value = $event.target.value }} /><div className="monitor-picker-options mt-2">
                        {vFor(filtered.value, (candidate) => (<label className="flex cursor-pointer items-center gap-3 rounded-lg p-3 hover:surface-hover" key={candidate.model}>
                            <input className="rounded"
                              type="checkbox"
                              checked={selected.value.includes(candidate.model)}
                              onChange={() => toggle(candidate.model)} />
                            <span className="min-w-0 flex-1 break-all text-sm">{candidate.model}</span>
                            <span className="badge badge-gray">{t(`channelMonitorV2.settings.picker.${candidate.source}`)}</span>
                          </label>))}
                        {!filtered.value.length ? <p className="p-6 text-center text-sm surface-muted">{t('channelMonitorV2.settings.picker.empty')}</p> : null}
                      </div><p className="mt-2 text-xs surface-muted">{t('channelMonitorV2.settings.picker.candidateHint')}</p></Fragment> : <Fragment><p className="my-3 text-xs surface-muted">{t('channelMonitorV2.settings.picker.bulkHint')}</p><textarea className="input min-h-36 resize-y"
                        aria-label={t('channelMonitorV2.settings.picker.bulkLabel')}
                        placeholder={t('channelMonitorV2.settings.picker.bulkPlaceholder')}
                        value={bulk.value ?? ''}
                        onChange={($event: any) => { bulk.value = $event.target.value }}></textarea><p className="mt-2 text-xs surface-muted">{t('channelMonitorV2.settings.picker.bulkCount', { count: pending.value.length })}</p></Fragment>}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--surface-edge)] pt-3">
                    <span className="text-xs surface-muted">{t('channelMonitorV2.settings.picker.pending', { count: pending.value.length })}</span>
                    <div className="flex gap-2">
                      <button className="btn btn-ghost btn-sm" type="button" onClick={close}>{t('common.cancel')}</button>
                      <button className="btn btn-primary btn-sm"
                        type="button"
                        disabled={!pending.value.length}
                        data-testid="picker-apply"
                        onClick={apply}>{t('channelMonitorV2.settings.picker.apply', { count: pending.value.length })}</button>
                    </div>
                  </div>
                </div> : null}</Portal>
    </>
  )
}
