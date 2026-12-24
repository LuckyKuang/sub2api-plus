import { useTranslation } from 'react-i18next'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, Input, Textarea } from '@/components/common/primitives'
import { Select } from './AdminUI'

export function NumberField({ label, value, onChange, min, max, step, required, nullable = false, hint, disabled }: {
  label: string; value: number | null | undefined; onChange: (value: number | null) => void
  min?: number; max?: number; step?: number | string; required?: boolean; nullable?: boolean; hint?: ReactNode; disabled?: boolean
}) {
  return <Input label={label} type="number" value={value ?? ''} min={min} max={max} step={step} required={required} disabled={disabled} hint={hint}
    onChange={raw => {
      if (raw === '') { onChange(nullable ? null : 0); return }
      const next = Number(raw)
      if (Number.isFinite(next)) onChange(next)
    }} />
}

export function StringListField({ label, value, onChange, rows = 4, hint }: {
  label: string; value: string[] | undefined; onChange: (value: string[]) => void; rows?: number; hint?: ReactNode
}) {
  const [text, setText] = useState((value ?? []).join('\n'))
  const emitted = useRef((value ?? []).join('\n'))
  useEffect(() => {
    const next = (value ?? []).join('\n')
    if (next !== emitted.current) { emitted.current = next; setText(next) }
  }, [value])
  return <Textarea label={label} value={text} onChange={raw => {
    setText(raw)
    const next = raw.split('\n').map(item => item.trim()).filter(Boolean)
    emitted.current = next.join('\n')
    onChange(next)
  }} rows={rows} hint={hint ?? 'One value per line.'} spellCheck={false} />
}

export interface StringMapRow { key: string; value: string }

export function StringMapField({ label, value, onChange, keyLabel = 'Source', valueLabel = 'Target', addLabel = 'Add mapping' }: {
  label?: string; value: Record<string, string> | null | undefined; onChange: (value: Record<string, string>) => void
  keyLabel?: string; valueLabel?: string; addLabel?: string
}) {
  const { t } = useTranslation()
  const [rows, setRows] = useState<StringMapRow[]>(() => Object.entries(value ?? {}).map(([key, entry]) => ({ key, value: entry })))
  const emitted = useRef(JSON.stringify(value ?? {}))
  useEffect(() => {
    const next = JSON.stringify(value ?? {})
    if (next !== emitted.current) { emitted.current = next; setRows(Object.entries(value ?? {}).map(([key, entry]) => ({ key, value: entry }))) }
  }, [value])
  const replace = (next: StringMapRow[]) => {
    setRows(next)
    const mapped = Object.fromEntries(next.filter(row => row.key.trim()).map(row => [row.key.trim(), row.value]))
    emitted.current = JSON.stringify(mapped)
    onChange(mapped)
  }
  return <fieldset className="space-y-2">
    {label && <legend className="input-label mb-2">{label}</legend>}
    {rows.map((row, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Input label={`${keyLabel} ${index + 1}`} value={row.key} onChange={key => replace(rows.map((entry, position) => position === index ? { ...entry, key } : entry))} />
      <Input label={`${valueLabel} ${index + 1}`} value={row.value} onChange={entry => replace(rows.map((current, position) => position === index ? { ...current, value: entry } : current))} />
      <Button variant="ghost" size="sm" onClick={() => replace(rows.filter((_, position) => position !== index))}>{t('common.remove', { defaultValue: 'Remove' })}</Button>
    </div>)}
    <Button variant="secondary" size="sm" onClick={() => replace([...rows, { key: '', value: '' }])}>{addLabel}</Button>
  </fieldset>
}

export function NumberMapField({ label, value, onChange }: {
  label: string; value: Record<string, number> | null | undefined; onChange: (value: Record<string, number>) => void
}) {
  const { t } = useTranslation()
  const rows = Object.entries(value ?? {})
  return <fieldset className="space-y-2">
    <legend className="input-label mb-2">{label}</legend>
    {rows.map(([key, entry], index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Input label={`Effort ${index + 1}`} value={key} onChange={nextKey => onChange(Object.fromEntries(rows.map(([currentKey, currentValue], position) => [position === index ? nextKey : currentKey, currentValue])))} />
      <NumberField label={`Multiplier ${index + 1}`} value={entry} min={0} step="0.1" onChange={next => onChange(Object.fromEntries(rows.map(([currentKey, currentValue], position) => [currentKey, position === index ? next ?? 0 : currentValue])))} />
      <Button variant="ghost" size="sm" onClick={() => onChange(Object.fromEntries(rows.filter((_, position) => position !== index)))}>{t('common.remove', { defaultValue: 'Remove' })}</Button>
    </div>)}
    <Button variant="secondary" size="sm" onClick={() => onChange({ ...(value ?? {}), '': 1 })}>{t('adminConsole.addEffort', { defaultValue: 'Add effort' })}</Button>
  </fieldset>
}

export function IdListField({ label, value, onChange, hint }: {
  label: string; value: number[] | undefined; onChange: (value: number[]) => void; hint?: ReactNode
}) {
  return <Input label={label} value={(value ?? []).join(', ')} hint={hint ?? 'Comma-separated numeric IDs.'}
    onChange={raw => onChange(raw.split(',').map(item => item.trim()).filter(Boolean).map(Number).filter(Number.isSafeInteger))} />
}

export function ChoiceField({ label, value, onChange, options, disabled, ariaLabel, placeholder }: {
  label: string; value: string | number; onChange: (value: string) => void; options: Array<{ value: string | number; label: string }>; disabled?: boolean; ariaLabel?: string; placeholder?: string
}) {
  return <Select label={label} ariaLabel={ariaLabel} placeholder={placeholder} value={value} onChange={onChange} options={options} disabled={disabled} searchable={false} />
}

export function SectionTitle({ title, description }: { title: string; description?: string }) {
  return <div><h3 className="text-sm font-semibold text-primary">{title}</h3>{description && <p className="mt-1 text-xs surface-muted">{description}</p>}</div>
}

export function useFieldId(prefix: string) {
  return useId().replaceAll(':', '') + `-${prefix}`
}
