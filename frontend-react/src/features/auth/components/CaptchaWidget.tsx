import { forwardRef, useCallback, useEffect, useImperativeHandle, useId, useRef, useState } from 'react'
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
export function resetTurnstileLoaderForTest(): void { turnstileScript = null }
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

const ALIYUN_POPUP_ID = 'aliyunCaptcha-window-popup'
const ALIYUN_MASK_ID = 'aliyunCaptcha-mask'
const ALIYUN_POPUP_TIMEOUT_MS = 8000
const ALIYUN_POPUP_WATCH_INTERVAL_MS = 300
const TENCENT_PROOF_MAX_AGE_MS = 4 * 60 * 1000

/** Local port of the CAPTCHA proof contract; all proofs are single-use. */
export const CaptchaWidget = forwardRef<CaptchaHandle, Props>(function CaptchaWidget({ settings, onVerify, onExpire, onError, label }, ref) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const proof = useRef<CaptchaProof | null>(null)
  const resolver = useRef<((value: CaptchaProof | null) => void) | null>(null)
  const rejecter = useRef<((error: Error) => void) | null>(null)
  const pendingVerification = useRef<Promise<CaptchaProof | null> | null>(null)
  const tencentError = useRef<Error | null>(null)
  const proofAt = useRef(0)
  const [ready, setReady] = useState(false); const [widgetVersion, setWidgetVersion] = useState(0)
  const [aliyunState, setAliyunState] = useState<'idle' | 'verifying' | 'verified'>('idle')
  const aliyunReady = useRef(false)
  const aliyunInitPromise = useRef<Promise<void> | null>(null)
  const aliyunWatchTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const elementId = `captcha-${useId().replace(/:/g, '')}`
  const tencent = useRef<TencentCaptchaInstance | null>(null)
  const callbacks = useRef({ onVerify, onExpire, onError })
  callbacks.current = { onVerify, onExpire, onError }
  const siteKey = settings.turnstile_site_key
  const turnstile = settings.turnstile_enabled === true && !!siteKey
  const tencentEnabled = settings.tencent_captcha_enabled === true && !!settings.tencent_captcha_app_id
  const aliyunEnabled = settings.aliyun_captcha_enabled === true && !!settings.aliyun_captcha_scene_id && !!settings.aliyun_captcha_prefix
  const provider = turnstile ? 'turnstile' : tencentEnabled ? 'tencent' : aliyunEnabled ? 'aliyun' : null
  const actionEnabled = provider === 'tencent' || provider === 'aliyun'
  const tencentRegion = normalizeTencentCaptchaRegion(settings.tencent_captcha_region)
  const aliyunRegion = settings.aliyun_captcha_region === 'sgp' ? 'sgp' : 'cn'

  const settle = useCallback((value: CaptchaProof | null, error?: Error) => {
    proofAt.current = value ? Date.now() : 0
    if (error) {
      proof.current = null
      const onError = callbacks.current.onError
      onError?.()
      if (onError) resolver.current?.(null)
      else rejecter.current?.(error)
    } else resolver.current?.(value)
    resolver.current = null; rejecter.current = null; pendingVerification.current = null
  }, [])

  const stopAliyunWatch = useCallback(() => {
    if (aliyunWatchTimer.current !== null) {
      clearInterval(aliyunWatchTimer.current)
      aliyunWatchTimer.current = null
    }
  }, [])

  const isAliyunPopupVisible = () => {
    const popup = document.getElementById(ALIYUN_POPUP_ID)
    return !!popup && window.getComputedStyle(popup).display !== 'none'
  }

  const handleAliyunParam = useCallback((value: string) => {
    stopAliyunWatch()
    const proofValue = { token: value, randstr: '' }
    proof.current = proofValue
    setAliyunState('verified')
    callbacks.current.onVerify?.(proofValue)
    settle(proofValue)
  }, [settle, stopAliyunWatch])

  const startAliyunWatch = useCallback(() => {
    stopAliyunWatch()
    const startedAt = Date.now()
    let seen = false
    aliyunWatchTimer.current = setInterval(() => {
      if (isAliyunPopupVisible()) { seen = true; return }
      if (seen || Date.now() - startedAt > ALIYUN_POPUP_TIMEOUT_MS) {
        stopAliyunWatch()
        proof.current = null
        setAliyunState('idle')
        settle(null)
        return
      }
      document.getElementById(elementId)?.click()
    }, ALIYUN_POPUP_WATCH_INTERVAL_MS)
  }, [elementId, settle, stopAliyunWatch])

  const ensureAliyunInit = useCallback(() => {
    if (provider !== 'aliyun') return Promise.resolve()
    if (aliyunInitPromise.current) return aliyunInitPromise.current
    const promise = loadAliyun(aliyunRegion, settings.aliyun_captcha_prefix || '').then(() => {
      if (aliyunReady.current) return
      if (!window.initAliyunCaptcha) throw new Error('Aliyun captcha script not ready')
      window.initAliyunCaptcha({
        SceneId: settings.aliyun_captcha_scene_id,
        prefix: settings.aliyun_captcha_prefix,
        mode: 'popup',
        element: `#${elementId}`,
        button: `#${elementId}`,
        captchaVerifyCallback: (value: string) => {
          handleAliyunParam(value)
          return { captchaResult: true }
        },
        onBizResultCallback: (bizResult: boolean) => { if (!bizResult) callbacks.current.onExpire?.() },
        getInstance: () => {},
        slideStyle: { width: 360, height: 40 },
        language: document.documentElement.lang.toLowerCase().startsWith('zh') ? 'cn' : 'en',
      })
      aliyunReady.current = true
    }).catch(error => {
      aliyunReady.current = false
      aliyunInitPromise.current = null
      callbacks.current.onError?.()
      throw error
    })
    aliyunInitPromise.current = promise
    return promise
  }, [provider, aliyunRegion, settings.aliyun_captcha_prefix, settings.aliyun_captcha_scene_id, elementId, handleAliyunParam])

  const tencentResult = useCallback((result: { ret: number; ticket?: string | null; randstr?: string | null; errorCode?: number }) => {
    if (result.ret === 0 && result.ticket && !String(result.ticket).startsWith('trerror_')) {
      const value = { token: result.ticket, randstr: result.randstr || '' }
      proof.current = value; callbacks.current.onVerify?.(value); settle(value)
    } else if (result.ret === 0 && result.ticket) settle(null, new Error('Tencent Captcha verification failed'))
    else settle(null)
  }, [settle])

  const createTencentInstance = useCallback((Ctor: new (...args: any[]) => TencentCaptchaInstance) => {
    if (!container.current) return null
    if (tencentRegion === 'intl') return new Ctor(container.current, settings.tencent_captcha_app_id!, tencentResult, { region: 'intl', enableAutoCheck: false, type: 'popup' })
    return new Ctor(settings.tencent_captcha_app_id!, tencentResult)
  }, [tencentRegion, settings.tencent_captcha_app_id, tencentResult])

  useEffect(() => {
    let cancelled = false
    if (provider === 'turnstile') void loadTurnstile().then(() => {
      if (cancelled || !container.current || !window.turnstile) return
      widgetId.current = window.turnstile.render(container.current, {
        sitekey: siteKey, theme: 'auto',
        callback: (token: string) => { proof.current = { token, randstr: '' }; proofAt.current = Date.now(); callbacks.current.onVerify?.(proof.current) },
        'expired-callback': () => { proof.current = null; callbacks.current.onExpire?.() },
        'error-callback': () => { proof.current = null; callbacks.current.onError?.() },
      })
      setReady(true)
    }).catch(() => { callbacks.current.onError?.(); if (!cancelled) setReady(true) })
    else if (provider === 'tencent') void loadTencentCaptcha(tencentRegion).then(Ctor => {
      if (cancelled || !container.current) return
      tencent.current = createTencentInstance(Ctor)
      setReady(true)
    }).catch(error => { tencentError.current = error; callbacks.current.onError?.(); if (!cancelled) setReady(true) })
    return () => {
      cancelled = true
      settle(null)
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current)
      widgetId.current = null
      tencent.current?.destroy(); tencent.current = null
    }
  }, [provider, siteKey, tencentRegion, widgetVersion, tencentResult, createTencentInstance, settle])

  useEffect(() => {
    if (provider !== 'aliyun') return
    let active = true
    void ensureAliyunInit().catch(() => { if (active) settle(null) })
    return () => {
      active = false
      stopAliyunWatch()
      settle(null)
      document.getElementById(ALIYUN_MASK_ID)?.remove()
      document.getElementById(ALIYUN_POPUP_ID)?.remove()
    }
  }, [provider, ensureAliyunInit, settle, stopAliyunWatch])

  const handleAliyunClick = useCallback(() => {
    if (aliyunState === 'verified') return
    setAliyunState('verifying')
    if (aliyunWatchTimer.current === null) startAliyunWatch()
    void ensureAliyunInit().catch(() => {
      stopAliyunWatch()
      setAliyunState('idle')
      settle(null)
    })
  }, [aliyunState, ensureAliyunInit, settle, startAliyunWatch, stopAliyunWatch])

  useImperativeHandle(ref, () => ({
    getProof: () => proof.current,
    reset() {
      stopAliyunWatch()
      settle(null)
      proof.current = null
      tencentError.current = null
      aliyunReady.current = false
      aliyunInitPromise.current = null
      setAliyunState('idle')
      if (widgetId.current) window.turnstile?.reset(widgetId.current)
      if (tencentEnabled) { tencent.current?.destroy(); tencent.current = null; setReady(false); setWidgetVersion(value => value + 1) }
    },
    verifyAction() {
      if (!actionEnabled) return Promise.resolve(null)
      if (pendingVerification.current) return pendingVerification.current
      if (provider === 'tencent' && proof.current && Date.now() - proofAt.current >= TENCENT_PROOF_MAX_AGE_MS) {
        proof.current = null; proofAt.current = 0
        tencent.current?.destroy(); tencent.current = null
        const verification = loadTencentCaptcha(tencentRegion).then(Ctor => {
          if (!container.current) throw tencentError.current || new Error('Tencent Captcha is unavailable')
          tencent.current = createTencentInstance(Ctor)
          if (!tencent.current) throw new Error('Tencent Captcha is unavailable')
          pendingVerification.current = new Promise<CaptchaProof | null>((resolve, reject) => { resolver.current = resolve; rejecter.current = reject })
          tencent.current.show()
          return pendingVerification.current
        })
        pendingVerification.current = verification
        return verification
      }
      if (proof.current) return Promise.resolve(proof.current)
      if (provider === 'tencent') {
        if (tencent.current) {
          pendingVerification.current = new Promise<CaptchaProof | null>((resolve, reject) => { resolver.current = resolve; rejecter.current = reject })
          tencent.current.show()
          return pendingVerification.current
        }
        return loadTencentCaptcha(tencentRegion).then(Ctor => {
          if (!container.current) throw tencentError.current || new Error('Tencent Captcha is unavailable')
          tencent.current = createTencentInstance(Ctor)
          if (!tencent.current) throw tencentError.current || new Error('Tencent Captcha is unavailable')
          pendingVerification.current = new Promise<CaptchaProof | null>((resolve, reject) => { resolver.current = resolve; rejecter.current = reject })
          tencent.current.show()
          return pendingVerification.current
        })
      }
      if (provider === 'aliyun') {
        const request = ensureAliyunInit().then(() => {
          setAliyunState('verifying')
          return new Promise<CaptchaProof | null>((resolve, reject) => {
            resolver.current = resolve; rejecter.current = reject
            startAliyunWatch()
            document.getElementById(elementId)?.click()
          })
        }).catch(() => { stopAliyunWatch(); setAliyunState('idle'); settle(null); return null })
        pendingVerification.current = request
        return request
      }
      return Promise.resolve(null)
    },
  }), [actionEnabled, provider, tencentEnabled, tencentRegion, elementId, settle, proofAt, createTencentInstance, ensureAliyunInit, startAliyunWatch, stopAliyunWatch])

  if (!provider) return null
  if (provider === 'aliyun') {
    return <div className="space-y-2">
      <div className="aliyun-captcha-wrapper">
        <button
          id={elementId}
          type="button"
          data-testid="captcha"
          data-provider="aliyun"
          className={'aliyun-captcha-button surface-control' + (aliyunState === 'verified' ? ' aliyun-captcha-button--verified' : '')}
          disabled={aliyunState === 'verified'}
          aria-label={label || t('auth.completeVerification')}
          onClick={handleAliyunClick}
        >
          <span>{aliyunState === 'verified' ? t('auth.captchaVerified') : aliyunState === 'verifying' ? t('auth.captchaVerifying') : t('auth.captchaClickToVerify')}</span>
        </button>
      </div>
    </div>
  }
  return <div className="space-y-2">
    {!ready && <p role="status" className="text-xs surface-muted">{t('common.loading')}</p>}
    <div id={elementId} ref={container} data-testid="captcha" data-provider={provider} aria-label={label || t('auth.completeVerification')} />
  </div>
})
