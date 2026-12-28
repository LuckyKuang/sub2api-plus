import { useEffect, useRef } from 'react'
import { Icon } from './Icon'

/** Port of components/common/SearchInput.vue: controlled text input that debounces the `onSearch` callback. */
export function SearchInput({ modelValue, onChange, onSearch, placeholder = 'Search...', debounceMs = 300 }: {
  modelValue: string; onChange: (value: string) => void; onSearch?: (value: string) => void; placeholder?: string; debounceMs?: number
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(onSearch)
  latest.current = onSearch
  useEffect(() => () => clearTimeout(timer.current), [])
  return <div className="relative w-full">
    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3"><Icon name="search" size="md" className="text-gray-400" /></div>
    <input value={modelValue} type="text" className="input pl-10" placeholder={placeholder}
      onChange={event => {
        const value = event.target.value
        onChange(value)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => latest.current?.(value), debounceMs)
      }} />
  </div>
}
export default SearchInput
