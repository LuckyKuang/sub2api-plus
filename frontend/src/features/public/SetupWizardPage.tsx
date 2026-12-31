import { resolveCompletedSetupRedirectPath } from '@/router/setupRedirect'
import { useAuthStore } from '@/stores/auth'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Input, Select } from '@/components/common'
import { getSetupStatus, install, testDatabase, testRedis, type InstallRequest } from '@/api/setup'
import { buildGatewayUrl } from '@/api/url'
import { requestMessage } from '../auth/auth-utils'
import './home.css'

export default function SetupWizardPage() {
  const { t } = useTranslation()
  const [step, setStep] = useState(0); const [error, setError] = useState(''); const [installing, setInstalling] = useState(false)
  const [installed, setInstalled] = useState(false); const [serviceReady, setServiceReady] = useState(false); const [checking, setChecking] = useState(false)
  const [dbConnected, setDbConnected] = useState(false); const [redisConnected, setRedisConnected] = useState(false); const [confirm, setConfirm] = useState('')
  const [form, setForm] = useState<InstallRequest>(() => ({ database: { host: 'localhost', port: 5432, user: 'postgres', password: '', dbname: 'sub2api', sslmode: 'disable' }, redis: { host: 'localhost', port: 6379, username: '', password: '', db: 0, enable_tls: false }, admin: { email: '', password: '' }, server: { host: '0.0.0.0', port: Number(window.location.port) || (window.location.protocol === 'https:' ? 443 : 80), mode: 'release' } }))
  const active = useRef(true)
  useEffect(() => { active.current = true; void getSetupStatus().then(status => { if (active.current && !status.needs_setup) {
    const { isAuthenticated, isAdmin } = useAuthStore.getState()
    window.location.replace(resolveCompletedSetupRedirectPath(isAuthenticated, isAdmin))
  } }).catch(() => undefined); return () => { active.current = false } }, [])
  const passwordValid = new TextEncoder().encode(form.admin.password).length >= 8 && new TextEncoder().encode(form.admin.password).length <= 72
  const canProceed = step === 0 ? dbConnected : step === 1 ? redisConnected : step === 2 ? !!form.admin.email.trim() && passwordValid && form.admin.password === confirm : true
  const update = <K extends keyof InstallRequest>(section: K, key: keyof InstallRequest[K], value: string | number | boolean) => setForm(previous => ({ ...previous, [section]: { ...previous[section], [key]: value } }))
  const dbTest = async () => {
    setChecking(true); setError(''); setDbConnected(false)
    try { await testDatabase(form.database); if (active.current) setDbConnected(true) } catch (err) { if (active.current) setError(requestMessage(err, t('setup.status.testConnection'))) } finally { if (active.current) setChecking(false) }
  }
  const redisTest = async () => {
    setChecking(true); setError(''); setRedisConnected(false)
    try { await testRedis(form.redis); if (active.current) setRedisConnected(true) } catch (err) { if (active.current) setError(requestMessage(err, t('setup.status.testConnection'))) } finally { if (active.current) setChecking(false) }
  }
  const performInstall = async () => {
    setInstalling(true); setError('')
    try { await install(form); if (!active.current) return; setInstalled(true); void waitForService() }
    catch (err) { if (active.current) setError(requestMessage(err, t('setup.status.installing'))) } finally { if (active.current) setInstalling(false) }
  }
  const waitForService = async () => {
    await new Promise(resolve => setTimeout(resolve, 3000))
    for (let attempt = 0; attempt < 60 && active.current; attempt++) {
      try {
        const response = await fetch(buildGatewayUrl('/setup/status'), { cache: 'no-store' })
        if (response.ok) { const body = await response.json() as { data?: { needs_setup?: boolean } }; if (!body.data?.needs_setup) { if (active.current) { setServiceReady(true); window.setTimeout(() => { if (active.current) window.location.assign('/login') }, 1500); return } } }
      } catch { /* restarting */ }
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    if (active.current) setError(t('setup.status.timeout'))
  }
  const stepLabels = [t('setup.database.title'), t('setup.redis.title'), t('setup.admin.title'), t('setup.ready.title')]
  const stepDescriptions = [t('setup.database.description'), t('setup.redis.description'), t('setup.admin.description'), t('setup.ready.description')]
  return <main className="home-page flex min-h-screen items-center justify-center p-[var(--shell-gutter)]">
    <div className="flex w-full min-w-0 max-w-2xl flex-col gap-[var(--shell-gap)]" aria-busy={installing || checking}>
      <header className="card page-head-card">
        <div className="page-head-copy">
          <h1 className="page-head-title sm:text-2xl">{t('setup.title')}</h1>
          <p className="page-head-desc">{t('setup.description')}</p>
        </div>
      </header>
      <ol className="card flex items-center justify-center gap-2 bg-linear-to-r from-primary-500/[0.06] via-transparent to-cyan-500/[0.06] px-3 py-5 sm:px-6">
        {stepLabels.map((label, index) => <li key={label} aria-current={index === step ? 'step' : undefined} className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center text-xs">
          <span className={'flex h-8 w-8 items-center justify-center rounded-lg font-semibold transition-all ' + (index < step ? 'bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-sm' : index === step ? 'bg-linear-to-br from-primary-400 to-primary-600 text-white shadow-md shadow-primary-500/30' : 'surface-subcard surface-muted')}>{index + 1}</span>
          <span className="hidden sm:block">{label}</span>
        </li>)}
      </ol>
      <section className="card overflow-hidden bg-linear-to-br from-primary-500/[0.04] via-transparent to-transparent">
        <div className="section-head">
          <div className="card-header-stack">
            <h2 className="card-title">{stepLabels[step]}</h2>
            <p className="card-desc">{stepDescriptions[step]}</p>
          </div>
        </div>
        <div className="section-body">
    {step === 0 && <div className="space-y-4">
      <Input label={t('setup.database.host')} value={form.database.host} onChange={value => { setDbConnected(false); update('database', 'host', value) }} />
      <Input label={t('setup.database.port')} type="number" value={form.database.port} onChange={value => { setDbConnected(false); update('database', 'port', Number(value)) }} />
      <Input label={t('setup.database.username')} value={form.database.user} onChange={value => { setDbConnected(false); update('database', 'user', value) }} />
      <Input label={t('setup.database.password')} type="password" value={form.database.password} onChange={value => { setDbConnected(false); update('database', 'password', value) }} />
      <Input label={t('setup.database.databaseName')} value={form.database.dbname} onChange={value => { setDbConnected(false); update('database', 'dbname', value) }} />
      <label className="block"><span className="input-label">{t('setup.database.sslMode')}</span><Select className="w-full" searchable={false} value={form.database.sslmode} options={[{ value: 'disable', label: 'disable' }, { value: 'require', label: 'require' }, { value: 'verify-full', label: 'verify-full' }]} onChange={value => { setDbConnected(false); update('database', 'sslmode', String(value)) }} /></label>
      <Button variant="secondary" loading={checking} onClick={() => void dbTest()}>{t('setup.status.testConnection')}</Button>{dbConnected && <p role="status" className="text-green-600">{t('setup.status.success')}</p>}
    </div>}
    {step === 1 && <div className="space-y-4">
      <Input label={t('setup.redis.host')} value={form.redis.host} onChange={value => { setRedisConnected(false); update('redis', 'host', value) }} />
      <Input label={t('setup.redis.port')} type="number" value={form.redis.port} onChange={value => { setRedisConnected(false); update('redis', 'port', Number(value)) }} />
      <Input label={t('setup.redis.username')} value={form.redis.username} onChange={value => { setRedisConnected(false); update('redis', 'username', value) }} />
      <Input label={t('setup.redis.password')} type="password" value={form.redis.password} onChange={value => { setRedisConnected(false); update('redis', 'password', value) }} />
      <Input label={t('setup.redis.database')} type="number" value={form.redis.db} onChange={value => { setRedisConnected(false); update('redis', 'db', Number(value)) }} />
      <Checkbox label={t('setup.redis.enableTls')} checked={form.redis.enable_tls} onChange={checked => { setRedisConnected(false); update('redis', 'enable_tls', checked) }} />
      <Button variant="secondary" loading={checking} onClick={() => void redisTest()}>{t('setup.status.testConnection')}</Button>{redisConnected && <p role="status" className="text-green-600">{t('setup.status.success')}</p>}
    </div>}
    {step === 2 && <div className="space-y-4">
      <Input id="setup-admin-email" label={t('setup.admin.email')} type="email" autoComplete="email" value={form.admin.email} onChange={value => update('admin', 'email', value)} />
      <Input id="setup-admin-password" label={t('setup.admin.password')} type="password" autoComplete="new-password" value={form.admin.password} onChange={value => update('admin', 'password', value)} error={form.admin.password && !passwordValid ? t('setup.admin.passwordLengthError') : undefined} />
      <Input id="setup-admin-confirm" label={t('setup.admin.confirmPassword')} type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={confirm && confirm !== form.admin.password ? t('setup.admin.passwordMismatch') : undefined} />
    </div>}
    {step === 3 && <div className="space-y-4">
      <div className="surface-subcard p-4"><p className="surface-muted">{t('setup.ready.database')}</p><p>{form.database.user}@{form.database.host}:{form.database.port}/{form.database.dbname}</p></div>
      <div className="surface-subcard p-4"><p className="surface-muted">{t('setup.ready.redis')}</p><p>{form.redis.host}:{form.redis.port}</p></div>
      <div className="surface-subcard p-4"><p className="surface-muted">{t('setup.ready.adminEmail')}</p><p>{form.admin.email}</p></div>
    </div>}
        </div>
      </section>
      <div className="card flex flex-col gap-3 bg-linear-to-r from-primary-500/[0.05] via-transparent to-transparent p-3 sm:p-4">
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {installed && <p role="status" className="text-green-600">{serviceReady ? t('setup.status.redirecting') : t('setup.status.restarting')}</p>}
        <div className="flex justify-between">{step > 0 && !installed ? <Button variant="secondary" disabled={installing || checking} onClick={() => { setStep(value => value - 1); setError('') }}>{t('common.back')}</Button> : <span />}
          {step < 3 ? <Button disabled={!canProceed || checking} onClick={() => { setStep(value => value + 1); setError('') }}>{t('common.next')}</Button> : !installed && <Button loading={installing} onClick={() => void performInstall()}>{t('setup.status.completeInstallation')}</Button>}
        </div>
      </div>
      <p className="text-center text-xs surface-muted"><Link to="/home">{t('errors.backToHome')}</Link></p>
    </div>
  </main>
}
