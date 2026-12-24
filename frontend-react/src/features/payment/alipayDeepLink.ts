export const ALIPAY_DEEP_LINK_FALLBACK_DELAY_MS = 2200
export const ALIPAY_EMBEDDED_BROWSER_FALLBACK_DELAY_MS = 300
export type AlipayDeepLinkState = 'idle' | 'launching' | 'backgrounded' | 'fallback'
export function buildAlipayDeepLink(qrCode: string): string {
  const code = qrCode.trim()
  return code ? `alipays://platformapi/startapp?saId=10000007&qrcode=${encodeURIComponent(code)}` : ''
}
export function isAlipaySchemeRestrictedBrowser(userAgent: string): boolean { return /MicroMessenger|MQQBrowser|\bQQ\//i.test(userAgent) }
interface EventTargetLike { addEventListener(type: string, listener: EventListener): void; removeEventListener(type: string, listener: EventListener): void }
interface VisibilityDocumentLike extends EventTargetLike { readonly hidden: boolean }
export interface AlipayDeepLinkLauncherOptions {
  qrCode: string
  document: VisibilityDocumentLike
  lifecycleTarget: EventTargetLike
  userAgent: string
  assignLocation: (url: string) => void
  onStateChange: (state: AlipayDeepLinkState) => void
  setTimer?: typeof setTimeout
  clearTimer?: typeof clearTimeout
}
export interface AlipayDeepLinkLauncher { launch(): void; dispose(): void }
export function createAlipayDeepLinkLauncher(options: AlipayDeepLinkLauncherOptions): AlipayDeepLinkLauncher {
  const setTimer = options.setTimer ?? setTimeout
  const clearTimer = options.clearTimer ?? clearTimeout
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  const setState = (state: AlipayDeepLinkState) => { if (!disposed) options.onStateChange(state) }
  const clear = () => { if (timer) { clearTimer(timer); timer = null } }
  const background = () => { clear(); setState('backgrounded') }
  const visibility: EventListener = () => { if (options.document.hidden) background() }
  const pageHide: EventListener = () => background()
  options.document.addEventListener('visibilitychange', visibility)
  options.lifecycleTarget.addEventListener('pagehide', pageHide)
  return {
    launch() {
      if (disposed) return
      clear()
      const deepLink = buildAlipayDeepLink(options.qrCode)
      if (!deepLink) { setState('fallback'); return }
      setState('launching')
      try { options.assignLocation(deepLink) } catch { setState('fallback'); return }
      timer = setTimer(() => {
        timer = null
        setState(options.document.hidden ? 'backgrounded' : 'fallback')
      }, isAlipaySchemeRestrictedBrowser(options.userAgent) ? ALIPAY_EMBEDDED_BROWSER_FALLBACK_DELAY_MS : ALIPAY_DEEP_LINK_FALLBACK_DELAY_MS)
    },
    dispose() { clear(); options.document.removeEventListener('visibilitychange', visibility); options.lifecycleTarget.removeEventListener('pagehide', pageHide); disposed = true },
  }
}
