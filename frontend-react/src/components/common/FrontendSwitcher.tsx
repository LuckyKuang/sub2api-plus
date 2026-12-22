import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getFrontendSelection, setFrontendDefault, setFrontendPreference, type FrontendFlavor, type FrontendSelection } from '@/api/admin/system'
import { ConfirmDialog } from './overlay'

type Pending = { kind: 'preference' | 'default'; flavor: FrontendFlavor | 'default' } | null

const errorText = (error: unknown, fallback: string) => {
  const value = error as { response?: { data?: { message?: string } }; message?: string }
  return value?.response?.data?.message || value?.message || fallback
}

export function FrontendSwitcher() {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<FrontendSelection | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Pending>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setSelection(await getFrontendSelection())
    } catch (cause) {
      setError(errorText(cause, t('version.frontend.loadFailed')))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { void load() }, [load])

  const requestPreference = (flavor: FrontendFlavor | 'default') => {
    if (!selection || saving) return
    const current = selection.override_frontend || 'default'
    if (current === flavor) return
    setPending({ kind: 'preference', flavor })
  }

  const requestDefault = (flavor: FrontendFlavor) => {
    if (!selection || saving || selection.default_frontend === flavor) return
    setPending({ kind: 'default', flavor })
  }

  const confirm = async () => {
    if (!pending || !selection || saving) return
    setSaving(true)
    setError('')
    try {
      const next = pending.kind === 'preference'
        ? await setFrontendPreference(pending.flavor)
        : await setFrontendDefault(pending.flavor as FrontendFlavor)
      const shouldReload = next.effective_frontend !== selection.effective_frontend
      setSelection(next)
      setPending(null)
      if (shouldReload) window.location.reload()
    } catch (cause) {
      setError(errorText(cause, t('version.frontend.saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="px-4 py-3 text-xs surface-muted">{t('version.frontend.loading')}</div>

  return <section data-testid="frontend-switcher" className="border-b border-[var(--surface-edge)] px-4 py-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-medium surface-muted">{t('version.frontend.title')}</h3>
      {selection && <span className="text-xs font-medium text-primary-600 dark:text-primary-400">{t(`version.frontend.${selection.effective_frontend}`)}</span>}
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
    {selection && <div className="mt-3 space-y-3">
      <div>
        <p className="mb-1.5 text-[11px] surface-muted">{t('version.frontend.personal')}</p>
        <div className="grid grid-cols-3 gap-1 rounded-lg surface-inset p-1" role="group" aria-label={t('version.frontend.personal')}>
          {(['default', 'vue', 'react'] as const).map(flavor => {
            const active = (selection.override_frontend || 'default') === flavor
            return <button key={flavor} type="button" disabled={saving} aria-pressed={active} onClick={() => requestPreference(flavor)}
              className={active ? 'rounded-md surface-field px-2 py-1.5 text-xs font-medium text-primary shadow-sm' : 'rounded-md px-2 py-1.5 text-xs surface-muted hover:surface-hover'}>
              {t(flavor === 'default' ? 'version.frontend.followDefault' : `version.frontend.${flavor}`)}
            </button>
          })}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] surface-muted">{t('version.frontend.globalDefault')}</p>
        <div className="grid grid-cols-2 gap-1 rounded-lg surface-inset p-1" role="group" aria-label={t('version.frontend.globalDefault')}>
          {(['vue', 'react'] as const).map(flavor => {
            const active = selection.default_frontend === flavor
            return <button key={flavor} type="button" disabled={saving} aria-pressed={active} onClick={() => requestDefault(flavor)}
              className={active ? 'rounded-md surface-field px-2 py-1.5 text-xs font-medium text-primary shadow-sm' : 'rounded-md px-2 py-1.5 text-xs surface-muted hover:surface-hover'}>
              {t(`version.frontend.${flavor}`)}
            </button>
          })}
        </div>
      </div>
    </div>}
    <ConfirmDialog open={!!pending} title={pending?.kind === 'default' ? t('version.frontend.globalConfirmTitle') : t('version.frontend.switchConfirmTitle')}
      message={pending?.kind === 'default' ? t('version.frontend.globalConfirmMessage') : t('version.frontend.switchConfirmMessage')}
      confirmText={t('common.confirm')} cancelText={t('common.cancel')} loading={saving}
      onClose={() => { if (!saving) setPending(null) }} onConfirm={() => void confirm()} />
  </section>
}
