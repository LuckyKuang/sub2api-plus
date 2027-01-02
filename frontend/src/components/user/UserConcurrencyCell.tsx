import { cls } from '@/utils/classNames'

interface Props {
  current: number
  max: number

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserConcurrencyCell(props: Props) {
  // Status color based on usage
  const { current, max } = props
  // Full: red
  // In use: yellow
  // Idle: gray
  const statusClass = current >= max && max > 0
    ? 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-400'
    : current > 0
      ? 'bg-yellow-100/[0.15] text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
      : 'surface-inset surface-muted'

  return (
    <div className={cls("flex items-center", props.className)}>
      <span className={cls([
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium',
        statusClass
      ])}>
        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
          <path strokeLinecap="round"
            strokeLinejoin="round"
            d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"></path>
        </svg>
        <span className="font-mono">{props.current}</span>
        <span className="surface-muted">/</span>
        <span className="font-mono">{props.max}</span>
      </span>
    </div>
  )
}
