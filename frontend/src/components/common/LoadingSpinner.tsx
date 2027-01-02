export default function LoadingSpinner({ size = 'md', color = 'primary' }: { size?: 'sm' | 'md' | 'lg' | 'xl'; color?: 'primary' | 'secondary' | 'white' | 'gray' }) {
  const sizes: Record<string, string> = { sm: 'w-4 h-4 border-2', md: 'w-8 h-8 border-2', lg: 'w-12 h-12 border-[3px]', xl: 'w-16 h-16 border-4' }
  const colors: Record<string, string> = { primary: 'text-primary-500', secondary: 'surface-muted', white: 'text-white', gray: 'surface-muted' }
  return <div role="status" aria-label="Loading" className={`inline-block animate-spin rounded-full border-solid border-current border-r-transparent ${sizes[size]} ${colors[color]}`}>
    <span className="sr-only">Loading</span>
  </div>
}
