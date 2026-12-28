import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { resetPassword } from '@/api/auth'
import { useAppStore } from '@/stores/app'

/** Port of frontend/src/views/auth/ResetPasswordView.vue. */
export default function ResetPasswordPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const email = params.get('email') || ''
  const token = params.get('token') || ''
  const invalid = !email || !token
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({ password: '', confirmPassword: '' })
  const [errorMessage, setErrorMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const notified = useRef(false)
  useEffect(() => {
    if (!invalid && !notified.current) { notified.current = true; return }
    if (invalid && !notified.current) {
      notified.current = true
      useAppStore.getState().showError(t('auth.invalidResetLink'))
    }
  }, [invalid, t])

  const validateForm = () => {
    const next = { password: '', confirmPassword: '' }
    let valid = true
    if (!password) { next.password = t('auth.passwordRequired'); valid = false }
    else if (password.length < 6) { next.password = t('auth.passwordMinLength'); valid = false }
    if (!confirmPassword) { next.confirmPassword = t('auth.confirmPasswordRequired'); valid = false }
    else if (password !== confirmPassword) { next.confirmPassword = t('auth.passwordsDoNotMatch'); valid = false }
    setErrors(next)
    const first = next.password || next.confirmPassword
    if (first) useAppStore.getState().showError(first)
    return valid
  }
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setErrorMessage('')
    if (!validateForm()) return
    setLoading(true)
    try {
      await resetPassword({ email, token, new_password: password })
      setSuccess(true)
      useAppStore.getState().showSuccess(t('auth.passwordResetSuccess'))
    } catch (error) {
      const err = error as { message?: string; response?: { data?: { detail?: string; code?: string } } }
      let message = t('auth.resetPasswordFailed')
      if (err.response?.data?.code === 'INVALID_RESET_TOKEN') message = t('auth.invalidOrExpiredToken')
      else if (err.response?.data?.detail) message = err.response.data.detail
      else if (err.message) message = err.message
      setErrorMessage(message)
      useAppStore.getState().showError(message)
    } finally {
      setLoading(false)
    }
  }

  return <AuthLayout spacious title={t('auth.resetPasswordTitle')} subtitle={t('auth.resetPasswordHint')}
    footer={<p className="surface-muted">
      {t('auth.rememberedPassword')}
      {' '}
      <Link to="/login" className="font-medium text-primary-600 transition-colors hover:text-primary-500 dark:text-primary-400 dark:hover:text-primary-300">{t('auth.signIn')}</Link>
    </p>}>
    {invalid ? <form onSubmit={event => event.preventDefault()} className="space-y-6">
      <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-6 dark:border-amber-800/50 dark:bg-amber-900/20">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100/[0.15] dark:bg-amber-800/50">
            <Icon name="exclamationCircle" size="lg" className="text-amber-600 dark:text-amber-400" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-amber-800 dark:text-amber-200">{t('auth.invalidResetLink')}</h3>
            <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">{t('auth.invalidResetLinkHint')}</p>
          </div>
        </div>
      </div>
      <div className="text-center">
        <Link to="/forgot-password" className="inline-flex items-center gap-2 font-medium text-primary-600 transition-colors hover:text-primary-500 dark:text-primary-400 dark:hover:text-primary-300">{t('auth.requestNewResetLink')}</Link>
      </div>
      <button type="submit" disabled className="btn btn-primary w-full">{t('auth.resetPassword')}</button>
    </form> : success ? <div className="space-y-6">
      <div className="rounded-lg border border-green-200 bg-green-50/[0.15] p-6 dark:border-green-800/50 dark:bg-green-900/20">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100/[0.15] dark:bg-green-800/50">
            <Icon name="checkCircle" size="lg" className="text-green-600 dark:text-green-400" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-green-800 dark:text-green-200">{t('auth.passwordResetSuccess')}</h3>
            <p className="mt-2 text-sm text-green-700 dark:text-green-300">{t('auth.passwordResetSuccessHint')}</p>
          </div>
        </div>
      </div>
      <div className="text-center">
        <Link to="/login" className="btn btn-primary inline-flex items-center gap-2">
          <Icon name="login" size="md" />{t('auth.signIn')}
        </Link>
      </div>
    </div> : <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label htmlFor="email" className="input-label">{t('auth.emailLabel')}</label>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
            <Icon name="mail" size="md" className="surface-muted" />
          </div>
          <input id="email" value={email} type="email" readOnly disabled className="input pl-11 surface-inset" />
        </div>
      </div>
      <div>
        <label htmlFor="password" className="input-label">{t('auth.newPassword')}</label>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
            <Icon name="lock" size="md" className="surface-muted" />
          </div>
          <input id="password" value={password} onChange={event => setPassword(event.target.value)} type={showPassword ? 'text' : 'password'}
            required autoComplete="new-password" disabled={loading}
            className={'input pl-11 pr-11' + (errors.password ? ' input-error' : '')} placeholder={t('auth.newPasswordPlaceholder')} />
          <button type="button" onClick={() => setShowPassword(!showPassword)}
            className="absolute inset-y-0 right-0 flex items-center pr-3.5 transition-colors hover:text-gray-600 dark:hover:text-dark-300 surface-muted">
            <Icon name={showPassword ? 'eyeOff' : 'eye'} size="md" />
          </button>
        </div>
      </div>
      <div>
        <label htmlFor="confirmPassword" className="input-label">{t('auth.confirmPassword')}</label>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
            <Icon name="lock" size="md" className="surface-muted" />
          </div>
          <input id="confirmPassword" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} type={showConfirmPassword ? 'text' : 'password'}
            required autoComplete="new-password" disabled={loading}
            className={'input pl-11 pr-11' + (errors.confirmPassword ? ' input-error' : '')} placeholder={t('auth.confirmPasswordPlaceholder')} />
          <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            className="absolute inset-y-0 right-0 flex items-center pr-3.5 transition-colors hover:text-gray-600 dark:hover:text-dark-300 surface-muted">
            <Icon name={showConfirmPassword ? 'eyeOff' : 'eye'} size="md" />
          </button>
        </div>
      </div>
      {errorMessage && <p role="alert" className="text-sm text-red-600">{errorMessage}</p>}
      <button type="submit" disabled={loading} className="btn btn-primary w-full">
        {loading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin text-white" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg> : <Icon name="checkCircle" size="md" className="mr-2" />}
        {loading ? t('auth.resettingPassword') : t('auth.resetPassword')}
      </button>
    </form>}
  </AuthLayout>
}
