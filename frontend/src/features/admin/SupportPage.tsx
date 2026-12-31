import { AssistedProfile } from '@/features/user/hooks/useViewedUser'
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { AdminSupportUser } from '@/api/admin/supportView'
import { useAuthStore } from '@/stores/auth'
import { adminSupportContext, beginSupportTransition, clearSupportExit, consumeSupportExit, endSupportTransition, requestSupportExit, setAdminSupportContext } from '@/utils/adminSupportContext'
import { parseAdminSupportTargetId, resolveAdminSupportRouteDecision, supportResourceFromPath, type AdminSupportResource } from '@/utils/adminSupport'
import { useAdminSupportViewStore } from '@/stores/adminSupportView'
import { Icon } from '@/components/common/Icon'

const pages: Record<AdminSupportResource, ComponentType> = {
  overview: lazy(() => import('@/features/user/DashboardPage')),
  'api-keys': lazy(() => import('@/features/user/KeysPage')),
  'async-images': lazy(() => import('@/features/user/ImageTasksPage')),
  'batch-images': lazy(() => import('@/features/user/ImageTasksPage')),
  usage: lazy(() => import('@/features/user/UsagePage')),
  channels: lazy(() => import('@/features/user/AvailableChannelsPage')),
  'channel-status': lazy(() => import('@/features/user/ChannelStatusPage')),
  subscriptions: lazy(() => import('@/features/payment/SubscriptionsPage')),
  orders: lazy(() => import('@/features/payment/OrdersPage')),
  profile: lazy(() => import('@/features/user/ProfilePage')),
  purchase: lazy(() => import('@/features/payment/PurchasePage')),
  redeem: lazy(() => import('@/features/user/RedeemPage')),
  affiliate: lazy(() => import('@/features/user/AffiliateViewPage')),
  custom: lazy(() => import('@/features/user/CustomPagePage')),
}

export default function SupportPage() {
  const { t } = useTranslation()
  const params = useParams()
  const location = useLocation()
  const actorId = useAuthStore(state => state.user?.id)
  const targetId = parseAdminSupportTargetId(params.user_id)
  const resource = supportResourceFromPath(location.pathname)
  const customId = params.id
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [profile, setProfile] = useState<AdminSupportUser | null>(null)
  const [attempt, setAttempt] = useState(0)
  const requestRef = useRef(0)
  const decision = resource && actorId ? resolveAdminSupportRouteDecision({ resource, targetUserId: targetId, actorUserId: actorId, customId }) : null
  const userId = decision?.kind === 'support' ? decision.userId : null

  useEffect(() => {
    const request = ++requestRef.current
    clearSupportExit()
    if (!userId || !actorId) { setStatus('loading'); return }
    beginSupportTransition()
    let pending = true
    const finishTransition = () => {
      if (!pending) return
      pending = false
      endSupportTransition()
    }
    setStatus('loading')
    setError('')
    setAdminSupportContext(null)
    useAdminSupportViewStore.getState().loadTarget(userId).then(profile => {
      if (request !== requestRef.current) return
      setAdminSupportContext({ userId, actorId, account: profile.username || profile.email })
      if (consumeSupportExit() || adminSupportContext.value?.userId !== userId) throw new Error('Assistance target changed')
      setProfile(profile)
      setStatus('ready')
    }).catch(err => {
      if (request !== requestRef.current) return
      setAdminSupportContext(null)
      setError(err instanceof Error ? err.message : t('admin.support.loadFailed'))
      setStatus('error')
    }).finally(finishTransition)
    return () => {
      requestRef.current += 1
      requestSupportExit()
      useAdminSupportViewStore.getState().clearTarget()
      setAdminSupportContext(null)
      finishTransition()
    }
  }, [userId, actorId, attempt, t])

  if (!decision) return <Navigate to="/admin/users" replace />
  if (decision.kind === 'safe-landing') return <Navigate to={decision.path} replace />
  if (decision.kind === 'self') return <Navigate to={decision.path} replace />
  const Page = pages[resource!]
  return <>
    {status === 'loading' && <div role="status" className="card state-card"><Icon name="refresh" className="animate-spin opacity-70" /><span>{t('common.loading')}</span></div>}
    {status === 'error' && <div role="alert" className="card state-card"><Icon name="exclamationCircle" className="text-red-500" /><p className="text-red-600">{error || t('admin.support.loadFailed')}</p><button className="btn btn-secondary mt-3" onClick={() => setAttempt(value => value + 1)}>{t('admin.support.retry')}</button></div>}
    {status === 'ready' && profile?.id === userId && adminSupportContext.value?.userId === userId && <AssistedProfile.Provider value={profile}><Suspense fallback={<div role="status" className="p-6">{t('common.loading')}</div>}><Page key={`${userId}:${resource}:${customId ?? ''}`} /></Suspense></AssistedProfile.Provider>}
  </>
}
