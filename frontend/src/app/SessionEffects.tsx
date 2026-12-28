import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useSignal } from '@/lib/useSignal'
import { useAdminComplianceStore } from '@/stores/adminCompliance'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { useAnnouncementStore } from '@/stores/announcements'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import { updateFavicon } from '@/utils/branding'
import { FeatureFlags, resolveFeatureFlag } from '@/utils/featureFlags'
import { AdminComplianceDialog } from '@/components/admin/AdminComplianceDialog'
import { AnnouncementPopup } from '@/components/common/AnnouncementPopup'
import { TitleTooltip } from '@/components/common/TitleTooltip'

export function SessionEffects() {
  const { pathname, search, hash } = useLocation()
  const actor = useAuthStore(state => state.isAuthenticated ? state.user?.id : undefined)
  const admin = useAuthStore(state => state.isAdmin)
  const logo = useAppStore(state => state.siteLogo)
  const subscriptions = useAppStore(state => resolveFeatureFlag(state.cachedPublicSettings, FeatureFlags.subscription))
  const target = useSignal(adminSupportContext)?.userId
  const transitioning = useSignal(supportTransitioning)
  const previousActor = useRef(actor)
  const lastLogin = useRef(actor)
  const awaitingTarget = pathname.startsWith('/admin/support/') && !target
  const ready = !!actor && !transitioning && !awaitingTarget

  useEffect(() => { updateFavicon(logo || '/logo.svg') }, [logo])
  useLayoutEffect(() => {
    if (!admin || actor !== previousActor.current) useAppStore.getState().clearVersionCache()
    if (actor !== previousActor.current) {
      useAnnouncementStore.getState().reset()
      useSubscriptionStore.getState().clear()
      useAdminComplianceStore.getState().reset()
      useAdminSupportViewStore.getState().reset()
    }
    previousActor.current = actor
  }, [actor, admin])

  useLayoutEffect(() => {
    const store = useAdminComplianceStore.getState()
    if (!actor || !admin) { store.reset(); return }
    const required = (event: Event) => store.requireAcknowledgement((event as CustomEvent).detail)
    window.addEventListener('admin-compliance-required', required)
    if (!store.initialized && !store.loading) void store.fetchStatus().catch(() => undefined)
    return () => window.removeEventListener('admin-compliance-required', required)
  }, [actor, admin])

  useEffect(() => {
    const store = useSubscriptionStore.getState()
    if (!actor || !subscriptions) { store.clear(); return }
    if (!ready) return
    void store.fetchActiveSubscriptions().catch(() => undefined)
    store.startPolling()
    return store.stopPolling
  }, [actor, ready, target, subscriptions])

  useEffect(() => {
    const freshLogin = actor && actor !== lastLogin.current
    lastLogin.current = actor
    if (!freshLogin || target) return
    const timer = window.setTimeout(() => {
      if (!adminSupportContext.value && !supportTransitioning.value) void useAnnouncementStore.getState().fetchAnnouncements(true)
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [actor, target])

  useEffect(() => {
    if (!ready) return
    const fetch = () => { void useAnnouncementStore.getState().fetchAnnouncements() }
    const onVisible = () => { if (document.visibilityState === 'visible') fetch() }
    fetch()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [ready, target, actor, pathname, search, hash])

  return <>
    <TitleTooltip key={pathname + search + hash} />
    {ready && !target && <AnnouncementPopup />}
    <AdminComplianceDialog />
  </>
}
