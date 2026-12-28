import { Icon } from './Icon'
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { useAppStore } from '@/stores/app'
import { useTranslation } from 'react-i18next'
import { Portal } from './overlay'
import { cx } from './primitives'
import './toast.css'

export type ToastType = 'success' | 'error' | 'warning' | 'info'
export interface ToastOptions { title?: string; duration?: number }
interface ToastRecord extends ToastOptions { id: string; type: ToastType; message: string }
interface ToastContextValue {
  showToast: (type: ToastType, message: string, duration?: number, options?: Omit<ToastOptions, 'duration'>) => string
  dismissToast: (id: string) => void
}
const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const toasts = useAppStore(state => state.toasts)
  const showToast = useAppStore(state => state.showToast)
  const dismissToast = useAppStore(state => state.hideToast)
  useEffect(() => () => useAppStore.getState().clearAllToasts(), [])
  const value = useMemo(() => ({ showToast, dismissToast }), [showToast, dismissToast])
  return <ToastContext.Provider value={value}>{children}<ToastViewport toasts={toasts} dismissToast={dismissToast} /></ToastContext.Provider>
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used within ToastProvider')
  return context
}

const symbols = { success: 'checkCircle', error: 'xCircle', warning: 'exclamationTriangle', info: 'infoCircle' } as const

export function ToastViewport({ toasts, dismissToast }: { toasts: ToastRecord[]; dismissToast: (id: string) => void }) {
  const { t } = useTranslation()
  return <Portal><div className="toast-stack pointer-events-none fixed z-[9999]" aria-live="polite" aria-atomic="true">
    {toasts.map(toast => <div key={toast.id} data-toast-id={toast.id} data-toast-type={toast.type}
      className={cx('toast-card pointer-events-auto', toast.duration !== undefined && toast.duration > 0 && 'toast-card-timed')}>
      <div className="toast-body">
        <div className="toast-icon" aria-hidden="true"><Icon name={symbols[toast.type]} size="md" /></div>
        <div className="toast-copy">{toast.title && <p className="toast-title">{toast.title}</p>}<p className="toast-message">{toast.message}</p></div>
        <button type="button" aria-label={t('common.close', { defaultValue: 'Close' })} onClick={() => dismissToast(toast.id)} className="toast-close"><Icon name="x" size="sm" /></button>
      </div>
      {toast.duration !== undefined && toast.duration > 0 && <div className="toast-progress-track" aria-hidden="true"><div className="toast-progress" style={{ animationDuration: `${toast.duration}ms` }} /></div>}
    </div>)}
  </div></Portal>
}
