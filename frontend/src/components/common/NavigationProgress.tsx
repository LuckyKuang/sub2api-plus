import { useNavigationLoading } from '@/composables/useNavigationLoading'
import './NavigationProgress.css'

/** Top-of-page progress bar shown while a route is slow to load. */
export function NavigationProgress() {
  const visible = useNavigationLoading()
  return <div className="navigation-progress" role="progressbar" aria-label="Loading" aria-valuenow={0} aria-valuemin={0} aria-valuemax={100}
    style={visible ? undefined : { display: 'none' }}>
    <div className="navigation-progress-bar" />
  </div>
}
