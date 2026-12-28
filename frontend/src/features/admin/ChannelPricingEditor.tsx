import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import channelsAPI, { type ChannelModelPricing, type ChannelTimePricing, type ModelPricingReference, type PricingInterval } from '@/api/admin/channels'
import { REASONING_EFFORT_LEVELS } from '@/constants/channel'
import { Button, Input, Switch } from '@/components/common/primitives'
import { ChoiceField, NumberField, SectionTitle, StringListField } from './formControls'
import { useAdminMutation } from './hooks'

const billingModes = [
  { value: 'token', label: 'Token' }, { value: 'per_request', label: 'Per request' }, { value: 'image', label: 'Image' }, { value: 'video', label: 'Video' },
]

const priceFields: Array<{ key: keyof ChannelModelPricing; label: string; step?: string }> = [
  { key: 'input_price', label: 'Input price / token', step: '0.000000001' },
  { key: 'output_price', label: 'Output price / token', step: '0.000000001' },
  { key: 'cache_write_price', label: 'Cache write / token', step: '0.000000001' },
  { key: 'cache_write_1h_price', label: 'Cache write 1h / token', step: '0.000000001' },
  { key: 'cache_write_12h_price', label: 'Cache write 12h / token', step: '0.000000001' },
  { key: 'cache_read_price', label: 'Cache read / token', step: '0.000000001' },
  { key: 'image_input_price', label: 'Image input / token', step: '0.000000001' },
  { key: 'image_output_price', label: 'Image output / token', step: '0.000000001' },
  { key: 'per_request_price', label: 'Per request price', step: '0.000001' },
  { key: 'fast_multiplier', label: 'Fast multiplier', step: '0.1' },
  { key: 'flex_multiplier', label: 'Flex multiplier', step: '0.1' },
  { key: 'ultrafast_multiplier', label: 'Ultrafast multiplier', step: '0.1' },
]

export function emptyPricing(platform: string): ChannelModelPricing {
  return {
    platform, models: [], billing_mode: 'token', input_price: null, output_price: null,
    cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: null,
    cache_read_price: null, fast_multiplier: null, flex_multiplier: null,
    ultrafast_multiplier: null, reasoning_effort_multipliers: null,
    image_input_price: null, image_output_price: null, per_request_price: null,
    intervals: [], time_pricing: null,
  }
}

export function normalizeChannelPricing(value: ChannelModelPricing[]): ChannelModelPricing[] {
  return value.map(entry => ({
    ...entry,
    reasoning_effort_multipliers: entry.reasoning_effort_multipliers ? Object.fromEntries(Object.entries(entry.reasoning_effort_multipliers).filter(([key]) => key.trim())) : entry.reasoning_effort_multipliers,
    intervals: (entry.intervals ?? []).map(interval => ({ ...interval })),
    time_pricing: entry.time_pricing ? { ...entry.time_pricing, periods: entry.time_pricing.periods.map(period => ({ ...period, start_time: normalizeClock(period.start_time), end_time: normalizeClock(period.end_time) })) } : null,
  }))
}

function normalizeClock(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? `${value}:00` : value
}
function clockSeconds(value: string, end: boolean) {
  if (end && value === '00:00:00') return 86400
  const [hours, minutes, seconds] = value.split(':').map(Number)
  return hours * 3600 + minutes * 60 + seconds
}
function modelPatternsConflict(left: string, right: string) {
  const a = left.toLowerCase(); const b = right.toLowerCase()
  const aw = a.endsWith('*'); const bw = b.endsWith('*')
  const ap = aw ? a.slice(0, -1) : a; const bp = bw ? b.slice(0, -1) : b
  return aw && bw ? ap.startsWith(bp) || bp.startsWith(ap) : aw ? bp.startsWith(ap) : bw ? ap.startsWith(bp) : ap === bp
}
export function findChannelModelConflict(value: ChannelModelPricing[]): [string, string] | null {
  for (let left = 0; left < value.length; left += 1) {
    for (let right = left + 1; right < value.length; right += 1) {
      if (value[left].platform.toLowerCase() !== value[right].platform.toLowerCase()) continue
      for (const a of value[left].models) for (const b of value[right].models) if (modelPatternsConflict(a, b)) return [a, b]
    }
  }
  return null
}
export function validateChannelPricing(value: ChannelModelPricing[]): string | null {
  for (const [ruleIndex, entry] of value.entries()) {
    if (!entry.platform.trim()) return `Pricing rule ${ruleIndex + 1} needs a platform`
    if (!entry.models.length) return `Pricing rule ${ruleIndex + 1} needs at least one model`
    const ownConflict = entry.models.flatMap((model, index) => entry.models.slice(index + 1).filter(other => modelPatternsConflict(model, other)).map(other => [model, other] as [string, string]))[0]
    if (ownConflict) return `Model patterns "${ownConflict[0]}" and "${ownConflict[1]}" conflict`
    for (const [effort, multiplier] of Object.entries(entry.reasoning_effort_multipliers ?? {})) {
      if (!(REASONING_EFFORT_LEVELS as readonly string[]).includes(effort)) return `Unknown reasoning effort "${effort}"`
      if (!Number.isFinite(multiplier) || multiplier <= 0) return `Reasoning effort "${effort}" needs a positive multiplier`
    }
    for (const [intervalIndex, interval] of entry.intervals.entries()) {
      const label = `Pricing rule ${ruleIndex + 1}, interval ${intervalIndex + 1}`
      if (!Number.isSafeInteger(interval.min_tokens) || interval.min_tokens < 0) return `${label}: minimum tokens must be a non-negative integer`
      if (interval.max_tokens != null && (!Number.isSafeInteger(interval.max_tokens) || interval.max_tokens <= interval.min_tokens)) return `${label}: maximum tokens must be greater than minimum tokens`
      for (const key of ['input_price', 'output_price', 'cache_write_price', 'cache_write_1h_price', 'cache_write_12h_price', 'cache_read_price', 'per_request_price'] as const) if (interval[key] != null && (!Number.isFinite(interval[key]) || interval[key]! < 0)) return `${label}: ${key.replaceAll('_', ' ')} cannot be negative`
      for (const key of ['input_multiplier', 'output_multiplier', 'cache_write_multiplier', 'cache_read_multiplier'] as const) if (interval[key] != null && (!Number.isFinite(interval[key]) || interval[key]! <= 0)) return `${label}: ${key.replaceAll('_', ' ')} must be positive`
    }
    if (entry.billing_mode === 'token' && entry.intervals.length) {
      const sorted = [...entry.intervals].sort((a, b) => a.min_tokens - b.min_tokens)
      for (let index = 0; index < sorted.length; index += 1) {
        if (sorted[index].max_tokens == null && index < sorted.length - 1) return `Pricing rule ${ruleIndex + 1}: the unbounded interval must be last`
        if (index > 0 && (sorted[index - 1].max_tokens == null || sorted[index - 1].max_tokens! > sorted[index].min_tokens)) return `Pricing rule ${ruleIndex + 1}: token intervals overlap`
      }
    }
    if ((entry.billing_mode === 'per_request' || entry.billing_mode === 'image') && entry.per_request_price == null && !entry.intervals.length) return `Pricing rule ${ruleIndex + 1}: per-request and image pricing require a price or token interval`
    const time = entry.time_pricing
    if (time?.periods.length) {
      try { new Intl.DateTimeFormat('en-US', { timeZone: time.timezone }) } catch { return `Pricing rule ${ruleIndex + 1}: choose a valid IANA timezone` }
      const periods: Array<{ start: number; end: number }> = []
      for (const period of time.periods) {
        const start = normalizeClock(period.start_time); const end = normalizeClock(period.end_time)
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(start) || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(end)) return `Pricing rule ${ruleIndex + 1}: time periods need HH:mm or HH:mm:ss`
        if (start === end) return `Pricing rule ${ruleIndex + 1}: time period start and end must differ`
        const startSeconds = clockSeconds(start, false); const endSeconds = clockSeconds(end, true)
        if (startSeconds >= endSeconds) return `Pricing rule ${ruleIndex + 1}: time periods cannot cross midnight`
        if (!Number.isFinite(period.multiplier) || period.multiplier <= 0 || Math.abs(period.multiplier * 100 - Math.round(period.multiplier * 100)) > 1e-8) return `Pricing rule ${ruleIndex + 1}: time multipliers must be positive with at most two decimals`
        periods.push({ start: startSeconds, end: endSeconds })
      }
      periods.sort((a, b) => a.start - b.start)
      for (let index = 1; index < periods.length; index += 1) if (periods[index].start < periods[index - 1].end) return `Pricing rule ${ruleIndex + 1}: time periods overlap`
    }
  }
  return findChannelModelConflict(value) ? `Model patterns "${findChannelModelConflict(value)!.join('" and "')}" conflict across pricing rules` : null
}

export function referenceToChannelPricing(reference: ModelPricingReference, platform: string): ChannelModelPricing {
  const entry = emptyPricing(platform)
  entry.models = [reference.model]
  if (reference.status !== 'priced' || !reference.pricing) return entry
  const card = reference.pricing
  return { ...entry, billing_mode: card.billing_mode, input_price: card.input_price, output_price: card.output_price, cache_write_price: card.cache_write_price, cache_write_1h_price: card.cache_write_1h_price ?? null, cache_write_12h_price: card.cache_write_12h_price ?? null, cache_read_price: card.cache_read_price, fast_multiplier: card.fast_multiplier, flex_multiplier: card.flex_multiplier, reasoning_effort_multipliers: card.reasoning_effort_multipliers ?? null, image_input_price: card.image_input_price, image_output_price: card.image_output_price, per_request_price: card.per_request_price, intervals: card.intervals.map(interval => ({ ...interval })) }
}

export function ChannelPricingEditor({ value, onChange, platform }: {
  value: ChannelModelPricing[]; onChange: (value: ChannelModelPricing[]) => void; platform?: string
}) {
  const { t } = useTranslation()
  const update = (index: number, patch: Partial<ChannelModelPricing>) => onChange(value.map((entry, position) => position === index ? { ...entry, ...patch } : entry))
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><SectionTitle title={t('adminConsole.modelPricing', { defaultValue: 'Model pricing' })} description="Blank prices remain null (unknown); zero remains an explicit free price. Values use backend per-token units." /><Button size="sm" variant="secondary" onClick={() => onChange([...value, emptyPricing(platform ?? 'anthropic')])}>{t('adminConsole.addPricingRule', { defaultValue: 'Add pricing rule' })}</Button></div>
    {!value.length && <p className="rounded-lg surface-inset p-3 text-sm surface-muted">{t('adminConsole.noPricingRules', { defaultValue: 'No pricing rules.' })}</p>}
    {value.map((entry, index) => <fieldset key={entry.id ?? `new-${index}`} className="space-y-4 rounded-lg border border-[var(--surface-edge)] p-4">
      <div className="flex items-center justify-between gap-3"><legend className="text-sm font-medium">{t('adminConsole.pricingRule', { defaultValue: 'Pricing rule' })} {index + 1}</legend><Button size="sm" variant="ghost" onClick={() => onChange(value.filter((_, position) => position !== index))}>{t('admin.accounts.opencodeGo.protocolRules.remove', { defaultValue: 'Remove rule' })}</Button></div>
      <div className="grid gap-3 md:grid-cols-2">
        {!platform && <Input label={t('common.platform', { defaultValue: 'Platform' })} value={entry.platform} onChange={next => update(index, { platform: next })} />}
        <ChoiceField label={t('adminConsole.billingMode', { defaultValue: 'Billing mode' })} value={entry.billing_mode} onChange={next => update(index, { billing_mode: next as ChannelModelPricing['billing_mode'] })} options={billingModes} />
      </div>
      <StringListField label={t('adminConsole.models', { defaultValue: 'Models' })} value={entry.models} onChange={models => update(index, { models })} />
      <ReferencePricingLookup entry={entry} onApply={pricing => update(index, { ...pricing, id: entry.id })} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {priceFields.map(field => <NumberField key={String(field.key)} label={field.label} value={entry[field.key] as number | null} nullable min={field.key.includes('multiplier') ? 0 : undefined} step={field.step} onChange={next => update(index, { [field.key]: next })} />)}
      </div>
      <details className="rounded-lg surface-inset p-3">
        <summary className="cursor-pointer text-sm font-medium">{t('adminConsole.reasoningEffortMultipliers', { defaultValue: 'Reasoning effort multipliers' })}</summary>
        <div className="mt-3 space-y-2">
          {(Object.keys(entry.reasoning_effort_multipliers ?? {})).map((effort, effortIndex) => <div key={effortIndex} className="grid grid-cols-[1fr_140px_auto] items-end gap-2">
            <Input label={`Effort ${effort || 'new'}`} value={effort} onChange={next => {
              const rows = Object.entries(entry.reasoning_effort_multipliers ?? {}).map(([key, multiplier]) => ({ key, multiplier }))
              const position = rows.findIndex(row => row.key === effort)
              rows[position] = { key: next, multiplier: rows[position]?.multiplier ?? 1 }
              update(index, { reasoning_effort_multipliers: Object.fromEntries(rows.map(row => [row.key, row.multiplier])) })
            }} />
            <NumberField label={t('admin.channels.form.multiplier', { defaultValue: 'Multiplier' })} value={entry.reasoning_effort_multipliers?.[effort]} min={0} step="0.1" onChange={next => update(index, { reasoning_effort_multipliers: { ...(entry.reasoning_effort_multipliers ?? {}), [effort]: next ?? 0 } })} />
            <Button size="sm" variant="ghost" onClick={() => { const next = { ...(entry.reasoning_effort_multipliers ?? {}) }; delete next[effort]; update(index, { reasoning_effort_multipliers: next }) }}>{t('common.remove', { defaultValue: 'Remove' })}</Button>
          </div>)}
          <Button size="sm" variant="secondary" onClick={() => update(index, { reasoning_effort_multipliers: { ...(entry.reasoning_effort_multipliers ?? {}), '': 1 } })}>{t('adminConsole.addEffort', { defaultValue: 'Add effort' })}</Button>
        </div>
      </details>
      <IntervalEditor value={entry.intervals} onChange={intervals => update(index, { intervals })} />
      <TimePricingEditor value={entry.time_pricing} onChange={time_pricing => update(index, { time_pricing })} />
    </fieldset>)}
  </div>
}

function ReferencePricingLookup({ entry, onApply }: { entry: ChannelModelPricing; onApply: (value: ChannelModelPricing) => void }) {
  const { t } = useTranslation()
  const [model, setModel] = useState(entry.models[0] ?? '')
  const [reference, setReference] = useState<ModelPricingReference | null>(null)
  const lookup = useAdminMutation({ mutate: (value: string) => channelsAPI.getModelDefaultPricing(entry.platform, value), onSuccess: setReference })
  return <div className="space-y-2 rounded-lg surface-inset p-3">
    <SectionTitle title={t('adminConsole.referencePriceLookup', { defaultValue: 'Reference-price lookup' })} description={t('adminConsole.referenceValuesAreNeverTreatedAsFree', { defaultValue: 'Reference values are never treated as free when unavailable. Applying a priced card preserves null versus zero.' })} />
    <div className="flex flex-wrap items-end gap-2"><Input label={t('adminConsole.referenceModel', { defaultValue: 'Reference model' })} value={model} onChange={setModel} /><Button size="sm" variant="secondary" loading={lookup.isPending} disabled={lookup.readOnly || !entry.platform.trim() || !model.trim()} onClick={() => lookup.mutate(model.trim())}>{t('adminConsole.lookUpReference', { defaultValue: 'Look up reference' })}</Button>{reference?.status === 'priced' && <Button size="sm" disabled={lookup.readOnly} onClick={() => onApply(referenceToChannelPricing(reference, entry.platform))}>{t('adminConsole.applyReference', { defaultValue: 'Apply reference' })}</Button>}</div>
    {reference && <div role="status" className="text-xs"><p className="font-medium">{reference.model} · {reference.status} · {reference.source}</p>{reference.matched_model !== reference.model && <p>{t('adminConsole.matchedModel', { defaultValue: 'Matched model:' })} {reference.matched_model}</p>}{reference.reason_code && <p>{reference.reason_code}</p>}{reference.status !== 'priced' && <p>Manual pricing is required; no zero price was substituted.</p>}</div>}
    {lookup.error && <p role="alert" className="text-xs text-red-600">{lookup.error.message}</p>}
  </div>
}

function IntervalEditor({ value, onChange }: { value: PricingInterval[]; onChange: (value: PricingInterval[]) => void }) {
  const { t } = useTranslation()
  const update = (index: number, patch: Partial<PricingInterval>) => onChange(value.map((entry, position) => position === index ? { ...entry, ...patch } : entry))
  return <details className="rounded-lg surface-inset p-3">
    <summary className="cursor-pointer text-sm font-medium">{t('adminConsole.tokenIntervals', { defaultValue: 'Token intervals (' })}{value.length})</summary>
    <div className="mt-3 space-y-3">
      {value.map((entry, index) => <div key={entry.id ?? `interval-${index}`} className="grid gap-2 md:grid-cols-3">
        <NumberField label={t('adminConsole.minimumTokens', { defaultValue: 'Minimum tokens' })} value={entry.min_tokens} min={0} onChange={next => update(index, { min_tokens: next ?? 0 })} />
        <NumberField label="Maximum tokens (blank = unlimited)" value={entry.max_tokens} nullable min={0} onChange={next => update(index, { max_tokens: next })} />
        <Input label={t('adminConsole.tierLabel', { defaultValue: 'Tier label' })} value={entry.tier_label} onChange={next => update(index, { tier_label: next })} />
        {(['input_price', 'output_price', 'cache_write_price', 'cache_read_price', 'input_multiplier', 'output_multiplier', 'cache_write_multiplier', 'cache_read_multiplier', 'per_request_price'] as const).map(key => <NumberField key={key} label={key.replaceAll('_', ' ')} value={entry[key]} nullable min={0} step="0.000000001" onChange={next => update(index, { [key]: next })} />)}
        <NumberField label={t('adminConsole.sortOrder', { defaultValue: 'Sort order' })} value={entry.sort_order} onChange={next => update(index, { sort_order: next ?? 0 })} />
        <Button size="sm" variant="ghost" onClick={() => onChange(value.filter((_, position) => position !== index))}>{t('adminConsole.removeInterval', { defaultValue: 'Remove interval' })}</Button>
      </div>)}
      <Button size="sm" variant="secondary" onClick={() => onChange([...value, { min_tokens: 0, max_tokens: null, tier_label: '', input_price: null, output_price: null, cache_write_price: null, cache_read_price: null, input_multiplier: null, output_multiplier: null, cache_write_multiplier: null, cache_read_multiplier: null, per_request_price: null, sort_order: value.length }])}>{t('adminConsole.addInterval', { defaultValue: 'Add interval' })}</Button>
    </div>
  </details>
}

function TimePricingEditor({ value, onChange }: { value: ChannelTimePricing | null; onChange: (value: ChannelTimePricing | null) => void }) {
  const { t } = useTranslation()
  const current = value ?? { timezone: 'UTC', weekdays_only: false, periods: [] }
  const update = (patch: Partial<ChannelTimePricing>) => onChange({ ...current, ...patch })
  return <details className="rounded-lg surface-inset p-3">
    <summary className="cursor-pointer text-sm font-medium">{t('adminConsole.timeBasedPricing', { defaultValue: 'Time-based pricing' })}</summary>
    <div className="mt-3 space-y-3">
      <div className="flex items-center gap-2"><Switch label={t('adminConsole.enableTimePricing', { defaultValue: 'Enable time pricing' })} checked={!!value} onChange={checked => onChange(checked ? current : null)} />{t('adminConsole.enableTimePricing', { defaultValue: 'Enable time pricing' })}</div>
      {value && <>
        <div className="grid gap-3 sm:grid-cols-2"><Input label={t('admin.settings.outboundIdentity.timezone', { defaultValue: 'Timezone' })} value={value.timezone} onChange={timezone => update({ timezone })} /><div className="flex items-end gap-2 pb-2"><Switch label={t('adminConsole.weekdaysOnly', { defaultValue: 'Weekdays only' })} checked={!!value.weekdays_only} onChange={weekdays_only => update({ weekdays_only })} />{t('adminConsole.weekdaysOnly', { defaultValue: 'Weekdays only' })}</div></div>
        {value.periods.map((period, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <Input label={t('admin.usageAlert.quietHoursStart', { defaultValue: 'Start' })} type="time" value={period.start_time} onChange={start_time => update({ periods: value.periods.map((entry, position) => position === index ? { ...entry, start_time } : entry) })} />
          <Input label={t('admin.usageAlert.quietHoursEnd', { defaultValue: 'End' })} type="time" value={period.end_time} onChange={end_time => update({ periods: value.periods.map((entry, position) => position === index ? { ...entry, end_time } : entry) })} />
          <NumberField label={t('admin.channels.form.multiplier', { defaultValue: 'Multiplier' })} value={period.multiplier} min={0} step="0.1" onChange={next => update({ periods: value.periods.map((entry, position) => position === index ? { ...entry, multiplier: next ?? 0 } : entry) })} />
          <Button size="sm" variant="ghost" onClick={() => update({ periods: value.periods.filter((_, position) => position !== index) })}>{t('common.remove', { defaultValue: 'Remove' })}</Button>
        </div>)}
        <Button size="sm" variant="secondary" onClick={() => update({ periods: [...value.periods, { start_time: '00:00', end_time: '23:59', multiplier: 1 }] })}>{t('admin.channels.form.addTimePeriod', { defaultValue: 'Add period' })}</Button>
      </>}
    </div>
  </details>
}

export function FeaturesConfigEditor({ value, onChange, platforms }: {
  value: Record<string, unknown> | undefined; onChange: (value: Record<string, unknown>) => void; platforms: string[]
}) {
  const { t } = useTranslation()
  const current = value ?? {}
  const webSearch = (current.web_search_emulation ?? {}) as Record<string, boolean>
  const imageBridge = (current.codex_image_generation_bridge ?? {}) as Record<string, boolean>
  return <fieldset className="space-y-3">
    <legend className="input-label">{t('adminConsole.providerFeatureSwitches', { defaultValue: 'Provider feature switches' })}</legend>
    {platforms.map(platform => <div key={platform} className="flex flex-wrap items-center gap-4 rounded-lg surface-inset p-3">
      <span className="text-sm font-medium">{platform}</span>
      <div className="flex items-center gap-2"><Switch label={`${platform} web search emulation`} checked={!!webSearch[platform]} onChange={checked => onChange({ ...current, web_search_emulation: { ...webSearch, [platform]: checked } })} />{t('adminConsole.webSearchEmulation', { defaultValue: 'Web search emulation' })}</div>
      {platform === 'openai' && <div className="flex items-center gap-2"><Switch label={t('adminConsole.openaiCodexImageGenerationBridge', { defaultValue: 'OpenAI Codex image generation bridge' })} checked={!!imageBridge.openai} onChange={checked => onChange({ ...current, codex_image_generation_bridge: { ...imageBridge, openai: checked } })} />{t('adminConsole.codexImageBridge', { defaultValue: 'Codex image bridge' })}</div>}
      {platform === 'anthropic' && <div className="flex items-center gap-2"><Switch label={t('adminConsole.anthropicBedrockClaudeCodeCompatibility', { defaultValue: 'Anthropic Bedrock Claude Code compatibility' })} checked={current.bedrock_cc_compat === true} onChange={checked => onChange({ ...current, bedrock_cc_compat: checked })} />{t('adminConsole.bedrockCcCompatibility', { defaultValue: 'Bedrock CC compatibility' })}</div>}
    </div>)}
    <p className="text-xs surface-muted">{t('adminConsole.unmanagedFeatureFieldsArePreservedWhenSaving', { defaultValue: 'Unmanaged feature fields are preserved when saving.' })}</p>
  </fieldset>
}
