/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react'
import { adminAPI } from '@/api/admin'
import type { UserAttributeDefinition, UserAttributeValuesMap } from '@/types'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Select } from '@/components/common/Select'

interface Props {
  userId?: number
  modelValue: UserAttributeValuesMap

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserAttributeForm(props: Props) {
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [loading, setLoading] = useState(false)
  const [attributes, setAttributes] = useState<UserAttributeDefinition[]>([])
  const [localValues, setLocalValues] = useState<Record<number, string | number>>({})

  function updateValue(attrId: number, value: string | number) {
    const next = { ...localValues, [attrId]: value }
    setLocalValues(next)
    emit('update:modelValue', next)
  }

  const isOptionSelected = (attrId: number, optionValue: string): boolean => {
    const value = localValues[attrId]
    if (typeof value !== 'string' || !value) return false
    try {
      const arr = JSON.parse(value)
      return Array.isArray(arr) && arr.includes(optionValue)
    } catch {
      return false
    }
  }

  const toggleMultiSelectOption = (attrId: number, optionValue: string) => {
    let arr: string[] = []
    const value = localValues[attrId]
    if (typeof value === 'string' && value) {
      try {
        arr = JSON.parse(value)
        if (!Array.isArray(arr)) arr = []
      } catch {
        arr = []
      }
    }

    const index = arr.indexOf(optionValue)
    if (index > -1) {
      arr.splice(index, 1)
    } else {
      arr.push(optionValue)
    }

    updateValue(attrId, JSON.stringify(arr))
  }

  useEffect(() => {
    if (props.modelValue && Object.keys(props.modelValue).length > 0) {
      setLocalValues({ ...props.modelValue })
    }
  }, [props.modelValue])

  useEffect(() => {
    if (!props.userId) {
      // Reset for new user
      setLocalValues({})
      return
    }
    const userId = props.userId
    void (async () => {
      try {
        const values = await adminAPI.userAttributes.getUserAttributeValues(userId)
        const valuesMap: UserAttributeValuesMap = {}
        values.forEach(v => {
          valuesMap[v.attribute_id] = v.value
        })
        setLocalValues({ ...valuesMap })
        emit('update:modelValue', { ...valuesMap })
      } catch (error) {
        console.error('Failed to load user attribute values:', error)
      }
    })()
  }, [props.userId, emit])

  useEffect(() => {
    let active = true
    setLoading(true)
    void (async () => {
      try {
        const list = await adminAPI.userAttributes.listEnabledDefinitions()
        if (active) setAttributes(list)
      } catch (error) {
        console.error('Failed to load attributes:', error)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [])

  return (
    <>
      {attributes.length > 0 ? <div className="space-y-4">
        {attributes.map((attr) => (<div key={attr.id}>
          <label className="input-label">{attr.name}{" "}{attr.required ? <span className="text-red-500">*</span> : null}</label>
          {attr.type === 'text' || attr.type === 'email' || attr.type === 'url' ? <input className="input"
            type={attr.type === 'text' ? 'text' : attr.type}
            required={attr.required}
            placeholder={attr.placeholder}
            value={localValues[attr.id] ?? ''}
            onChange={($event: any) => updateValue(attr.id, $event.target.value)} /> : attr.type === 'number' ? <input className="input"
            type="number"
            required={attr.required}
            placeholder={attr.placeholder}
            min={attr.validation?.min}
            max={attr.validation?.max}
            value={localValues[attr.id] ?? ''}
            onChange={($event: any) => updateValue(attr.id, Number($event.target.value))} /> : attr.type === 'date' ? <DateTimePicker className="input"
            aria-label={attr.name}
            type="date"
            required={attr.required}
            value={String(localValues[attr.id] ?? '')}
            onChange={(v: any) => updateValue(attr.id, v)} /> : attr.type === 'textarea' ? <textarea className="input"
            required={attr.required}
            placeholder={attr.placeholder}
            rows={3}
            value={localValues[attr.id] ?? ''}
            onChange={($event: any) => updateValue(attr.id, $event.target.value)}></textarea> : attr.type === 'select' ? <Select options={attr.options || []}
            value={localValues[attr.id]}
            onChange={(v: any) => updateValue(attr.id, v)} /> : attr.type === 'multi_select' ? <div className="space-y-2">
            {attr.options.map((opt) => (<label className="flex items-center gap-2" key={opt.value}>
              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600"
                type="checkbox"
                value={opt.value}
                checked={isOptionSelected(attr.id, opt.value)}
                onChange={() => toggleMultiSelectOption(attr.id, opt.value)} />
              <span className="text-sm surface-muted">{opt.label}</span>
            </label>))}
          </div> : null}
          {attr.description ? <p className="input-hint">{attr.description}</p> : null}
        </div>))}
      </div> : loading ? <div className="flex justify-center py-4">
        <svg className="h-5 w-5 animate-spin text-gray-400" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
      </div> : null}
    </>
  )
}
