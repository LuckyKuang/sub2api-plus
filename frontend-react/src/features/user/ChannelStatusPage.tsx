import { useEffect } from 'react'
import { useAppStore } from '@/stores/app'
import { getChannelMonitorMode, isChannelMonitorRouteEnabled } from '@/utils/featureFlags'
import ChannelStatusV1View from './channelStatus/ChannelStatusV1View'
import ChannelStatusV2View from './channelStatus/ChannelStatusV2View'
import ChannelStatusV3View from './channelStatus/ChannelStatusV3View'

export default function ChannelStatusPage() {
  // Subscribe to settings so a reload on focus re-evaluates the saved mode.
  useAppStore(state => state.cachedPublicSettings)
  const fetchSettings = useAppStore(state => state.fetchPublicSettings)
  useEffect(() => {
    const refreshSavedMode = () => { if (document.visibilityState === 'visible') void fetchSettings(true) }
    window.addEventListener('focus', refreshSavedMode)
    document.addEventListener('visibilitychange', refreshSavedMode)
    return () => { window.removeEventListener('focus', refreshSavedMode); document.removeEventListener('visibilitychange', refreshSavedMode) }
  }, [fetchSettings])
  if (!isChannelMonitorRouteEnabled()) return null
  const mode = getChannelMonitorMode()
  if (mode === 'v1') return <ChannelStatusV1View />
  if (mode === 'v2') return <ChannelStatusV2View />
  if (mode === 'v3') return <ChannelStatusV3View />
  return null
}
