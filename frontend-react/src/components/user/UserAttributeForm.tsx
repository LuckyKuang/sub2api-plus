/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// Ported 1:1 from frontend/src/components/user/UserAttributeForm.vue
import { useSetup, ref, watch, onMounted, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api/admin'
import type { UserAttributeDefinition, UserAttributeValuesMap } from '@/types'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Select } from '@/components/common/Select'

interface Emits {
  (e: 'update:modelValue', value: UserAttributeValuesMap): void
}

interface Props {
  userId?: number
  modelValue: UserAttributeValuesMap

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserAttributeForm(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    interface Props {
      userId?: number
      modelValue: UserAttributeValuesMap
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const loading = ref(false)
    const attributes = ref<UserAttributeDefinition[]>([])
    const localValues = ref<UserAttributeValuesMap>({})

    const loadAttributes = async () => {
      loading.value = true
      try {
        attributes.value = await adminAPI.userAttributes.listEnabledDefinitions()
      } catch (error) {
        console.error('Failed to load attributes:', error)
      } finally {
        loading.value = false
      }
    }

    const loadUserValues = async () => {
      if (!props.userId) return

      try {
        const values = await adminAPI.userAttributes.getUserAttributeValues(props.userId)
        const valuesMap: UserAttributeValuesMap = {}
        values.forEach(v => {
          valuesMap[v.attribute_id] = v.value
        })
        localValues.value = { ...valuesMap }
        emit('update:modelValue', localValues.value)
      } catch (error) {
        console.error('Failed to load user attribute values:', error)
      }
    }

    const emitChange = () => {
      emit('update:modelValue', { ...localValues.value })
    }

    const isOptionSelected = (attrId: number, optionValue: string): boolean => {
      const value = localValues.value[attrId]
      if (!value) return false
      try {
        const arr = JSON.parse(value)
        return Array.isArray(arr) && arr.includes(optionValue)
      } catch {
        return false
      }
    }

    const toggleMultiSelectOption = (attrId: number, optionValue: string) => {
      let arr: string[] = []
      const value = localValues.value[attrId]
      if (value) {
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

      localValues.value[attrId] = JSON.stringify(arr)
      emitChange()
    }

    watch(() => props.modelValue, (newVal) => {
      if (newVal && Object.keys(newVal).length > 0) {
        localValues.value = { ...newVal }
      }
    }, { immediate: true })

    watch(() => props.userId, (newUserId) => {
      if (newUserId) {
        loadUserValues()
      } else {
        // Reset for new user
        localValues.value = {}
      }
    }, { immediate: true })

    onMounted(() => {
      loadAttributes()
    })

    return { emitChange, isOptionSelected, toggleMultiSelectOption, attributes, localValues, loading }
  }, props)
  const { emitChange, isOptionSelected, toggleMultiSelectOption, attributes, localValues, loading } = $s
  return (
    <>
      {attributes.value.length > 0 ? <div className="space-y-4">
                {vFor(attributes.value, (attr) => (<div key={attr.id}>
                    <label className="input-label">{attr.name}{" "}{attr.required ? <span className="text-red-500">*</span> : null}</label>
                    {attr.type === 'text' || attr.type === 'email' || attr.type === 'url' ? <input className="input"
                        type={attr.type === 'text' ? 'text' : attr.type}
                        required={attr.required}
                        placeholder={attr.placeholder}
                        onInput={emitChange}
                        value={localValues.value[attr.id] ?? ''}
                        onChange={($event: any) => { localValues.value[attr.id] = $event.target.value }} /> : attr.type === 'number' ? <input className="input"
                        type="number"
                        required={attr.required}
                        placeholder={attr.placeholder}
                        min={attr.validation?.min}
                        max={attr.validation?.max}
                        onInput={emitChange}
                        value={localValues.value[attr.id] ?? ''}
                        onChange={($event: any) => { localValues.value[attr.id] = toNumber($event.target.value) }} /> : attr.type === 'date' ? <DateTimePicker className="input"
                        aria-label={attr.name}
                        type="date"
                        required={attr.required}
                        onInput={emitChange}
                        value={localValues.value[attr.id]}
                        onChange={(v: any) => { localValues.value[attr.id] = v; emitChange() }} /> : attr.type === 'textarea' ? <textarea className="input"
                        required={attr.required}
                        placeholder={attr.placeholder}
                        rows="3"
                        onInput={emitChange}
                        value={localValues.value[attr.id] ?? ''}
                        onChange={($event: any) => { localValues.value[attr.id] = $event.target.value }}></textarea> : attr.type === 'select' ? <Select options={attr.options || []}
                        value={localValues.value[attr.id]}
                        onChange={(v: any) => { localValues.value[attr.id] = v; emitChange() }} /> : attr.type === 'multi_select' ? <div className="space-y-2">
                        {vFor(attr.options, (opt) => (<label className="flex items-center gap-2" key={opt.value}>
                            <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600"
                              type="checkbox"
                              value={opt.value}
                              checked={isOptionSelected(attr.id, opt.value)}
                              onChange={($event: any) => toggleMultiSelectOption(attr.id, opt.value)} />
                            <span className="text-sm surface-muted">{opt.label}</span>
                          </label>))}
                      </div> : null}
                    {attr.description ? <p className="input-hint">{attr.description}</p> : null}
                  </div>))}
              </div> : loading.value ? <div className="flex justify-center py-4">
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
