import { forwardRef, useEffect, useImperativeHandle, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadTencentCaptcha, normalizeTencentCaptchaRegion } from '@/utils/tencentCaptcha'
import type { PublicSettings } from '@/types'

export interface CaptchaProof { token: string; randstr: string }
export interface CaptchaHandle {
  reset(): void
  getProof(): CaptchaProof | null
  verifyAction(): Promise<CaptchaProof | null>
}
interface TencentCaptchaInstance { show(): void; destroy(): void }
interface Props {
  settings: Pick<PublicSettings, 'turnstile_enabled' | 'turnstile_site_key' | 'tencent_captcha_enabled' | 'tencent_captcha_app_id' | 'tencent_captcha_region' | 'aliyun_captcha_enabled' | 'aliyun_captcha_scene_id' | 'aliyun_captcha_prefix' | 'aliyun_captcha_region'>
  onVerify?(proof: CaptchaProof): void
  onExpire?(): void
  onError?(): void
  label?: string
}
declare global {
  interface Window {
    turnstile?: { render(element: HTMLElement, options: Record<string, unknown>): string; remove(id: string): void; reset(id?: string): void }
    AliyunCaptchaConfig?: { region: string; prefix: string }
    initAliyunCaptcha?: (options: Record<string, unknown>) => void
  }
}
let turnstileScript: Promise<void> | null = null
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve()
  if (!turnstileScript) turnstileScript = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => { turnstileScript = null; reject(new Error('captcha load failed')) }
    document.head.appendChild(script)
  })
  return turnstileScript
}

let aliyunScript: Promise<void> | null = null
function loadAliyun(region: string, prefix: string): Promise<void> {
  window.AliyunCaptchaConfig = { region, prefix }
  if (window.initAliyunCaptcha) return Promise.resolve()
  if (!aliyunScript) aliyunScript = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src*="aliyunCaptcha/AliyunCaptcha"]')
    const script = existing || document.createElement('script')
    if (!existing) { script.src = 'https://o.alicdn.com/captcha-front-end/aliyunCaptcha/AliyunCaptcha.js'; script.async = true; document.head.appendChild(script) }
    script.addEventListener('load', () => resolve(), { once: true })
    script.addEventListener('error', () => { aliyunScript = null; reject(new Error('captcha load failed')) }, { once: true })
  })
  return aliyunScript
}

/** Local port of the CAPTCHA proof contract; all proofs are single-use. */
export const CaptchaWidget = forwardRef<CaptchaHandle, Props>(function CaptchaWidget({ settings, onVerify, onExpire, onError, label }, ref) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const proof = useRef<CaptchaProof | null>(null)
  const resolver = useRef<((value: CaptchaProof | null) => void) | null>(null)
  const [ready, setReady] = useState(false); const [widgetVersion, setWidgetVersion] = useState(0)
  const elementId = `captcha-${useId().replace(/:/g, '')}`
  const tencent = useRef<TencentCaptchaInstance | null>(null)
  const callbacks = useRef({ onVerify, onExpire, onError })
  callbacks.current = { onVerify, onExpire, onError }
  const siteKey = settings.turnstile_site_key
  const turnstile = settings.turnstile_enabled && !!siteKey
  const tencentEnabled = settings.tencent_captcha_enabled === true && !!settings.tencent_captcha_app_id
  const aliyunEnabled = settings.aliyun_captcha_enabled === true && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
  const actionEnabled = tencentEnabled || aliyunEnabled

  useEffect(() => {
    let cancelled = false
    if (turnstile) void loadTurnstile().then(() => {
      if (cancelled || !container.current || !window.turnstile) return
      widgetId.current = window.turnstile.render(container.current, {
        sitekey: siteKey, theme: 'auto',
        callback: (token: string) => { proof.current = { token, randstr: '' }; callbacks.current.onVerify?.(proof.current) },
        'expired-callback': () => { proof.current = null; callbacks.current.onExpire?.() },
        'error-callback': () => { proof.current = null; callbacks.current.onError?.() },
      })
      setReady(true)
    }).catch(() => callbacks.current.onError?.())
    else if (tencentEnabled) void loadTencentCaptcha(normalizeTencentCaptchaRegion(settings.tencent_captcha_region)).then(Ctor => {
      if (cancelled || !container.current) return
      if (settings.tencent_captcha_region === 'intl') tencent.current = new Ctor(container.current, settings.tencent_captcha_app_id!, result => {
        if (result.ret === 0 && result.ticket) {
          proof.current = { token: result.ticket, randstr: result.randstr || '' }
          callbacks.current.onVerify?.(proof.current)
          resolver.current?.(proof.current)
          resolver.current = null
        } else { callbacks.current.onError?.(); resolver.current?.(null); resolver.current = null }
      }, { region: 'intl' })
      else tencent.current = new Ctor(settings.tencent_captcha_app_id!, result => {
        if (result.ret === 0 && result.ticket) {
          proof.current = { token: result.ticket, randstr: result.randstr || '' }
          callbacks.current.onVerify?.(proof.current)
          resolver.current?.(proof.current)
          resolver.current = null
        } else { callbacks.current.onError?.(); resolver.current?.(null); resolver.current = null }
      })
      setReady(true)
    }).catch(() => callbacks.current.onError?.())
    return () => {
      cancelled = true
      resolver.current?.(null); resolver.current = null
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current)
      widgetId.current = null
      tencent.current?.destroy(); tencent.current = null
    }
  }, [turnstile, siteKey, tencentEnabled, settings.tencent_captcha_app_id, settings.tencent_captcha_region, aliyunEnabled, widgetVersion])

  useImperativeHandle(ref, () => ({
    getProof: () => proof.current,
    reset() {
      proof.current = null
      if (widgetId.current) window.turnstile?.reset(widgetId.current)
      if (tencentEnabled) { tencent.current?.destroy(); tencent.current = null; setReady(false); setWidgetVersion(value => value + 1) }
    },
    verifyAction() {
      if (!actionEnabled) return Promise.resolve(null)
      if (tencentEnabled && tencent.current) {
        tencent.current.show()
        return new Promise(resolve => { resolver.current = resolve })
      }
      if (aliyunEnabled) return loadAliyun(settings.aliyun_captcha_region || 'cn', settings.aliyun_captcha_prefix || '').then(() => new Promise<CaptchaProof | null>(resolve => {
        resolver.current = resolve
        window.initAliyunCaptcha?.({
          SceneId: settings.aliyun_captcha_scene_id, prefix: settings.aliyun_captcha_prefix,
          mode: 'popup', element: `#${elementId}`, button: `#${elementId}`,
          language: document.documentElement.lang.toLowerCase().startsWith('zh') ? 'cn' : 'en',
          captchaVerifyCallback: (value: string) => {
            proof.current = { token: value, randstr: '' }; callbacks.current.onVerify?.(proof.current)
            resolver.current?.(proof.current); resolver.current = null
            return { captchaResult: true }
          },
        })
      })).catch(() => { callbacks.current.onError?.(); return null })
      return Promise.resolve(null)
    },
  }), [actionEnabled, tencentEnabled, aliyunEnabled, settings.aliyun_captcha_prefix, settings.aliyun_captcha_scene_id, settings.aliyun_captcha_region, elementId])

  if (!turnstile && !actionEnabled) return null
  return <div className="space-y-2">
    {!ready && <p role="status" className="text-xs surface-muted">{t('common.loading')}</p>}
    <div id={elementId} ref={container} data-testid="captcha" aria-label={label || t('auth.completeVerification')} />
  </div>
})
