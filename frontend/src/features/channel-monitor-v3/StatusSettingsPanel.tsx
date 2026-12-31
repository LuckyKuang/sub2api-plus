import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getStatusConfig, updateStatusConfig, type StatusConfig } from '@/api/channelMonitorV3'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { Toggle } from '@/components/common/Toggle'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'

type NumericKey = Exclude<keyof StatusConfig, 'version' | 'disabled_platforms'>
const fields: Array<{ key: NumericKey; min: number; max: number; step?: number }> = [
  { key: 'minimum_samples', min: 1, max: 10000 },
  { key: 'warning_error_rate', min: 0.001, max: 0.999, step: 0.001 },
  { key: 'outage_error_rate', min: 0.001, max: 1, step: 0.001 },
  { key: 'warning_ttft_ms', min: 100, max: 300000 },
  { key: 'abnormal_windows', min: 1, max: 10 },
  { key: 'recovery_windows', min: 1, max: 10 },
]

export default function StatusSettingsPanel({ className }: { className?: string }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<StatusConfig | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try { setDraft(await getStatusConfig()) }
    catch (error) { useAppStore.getState().showToast('error', extractApiErrorMessage(error, t('channelMonitorV3.settings.loadFailed'))) }
    finally { setLoading(false) }
  }, [t])
  useEffect(() => { void load() }, [load])

  const setPlatform = (platform: string, enabled: boolean) => {
    setDraft(current => current ? { ...current, disabled_platforms: enabled ? current.disabled_platforms.filter(name => name !== platform) : [...current.disabled_platforms, platform] } : current)
  }
  const save = async () => {
    if (!draft) return
    setSaving(true)
    try {
      const next = await updateStatusConfig({ ...draft, disabled_platforms: [...draft.disabled_platforms] })
      setDraft(next)
      useAppStore.getState().showToast('success', t('channelMonitorV3.settings.saved'))
    } catch (error) {
      useAppStore.getState().showToast('error', extractApiErrorMessage(error, t('channelMonitorV3.settings.saveFailed')))
    } finally { setSaving(false) }
  }

  return <form className={'card tone-indigo ' + (className || '')} onSubmit={event => { event.preventDefault(); void save() }}>
    <div className="section-head">
      <div className="card-header-stack">
        <h2 className="card-title">{t('channelMonitorV3.settings.title')}</h2>
        <p className="card-desc">{t('channelMonitorV3.settings.description')}</p>
      </div>
    </div>
    <div className="section-body">
    {draft ? <fieldset className="mt-2" disabled={saving || loading}>
      <legend className="text-sm font-semibold text-gray-900 dark:text-white">{t('channelMonitorV3.settings.platformsTitle')}</legend>
      <p className="mt-2 text-sm surface-muted">{t('channelMonitorV3.settings.platformsHint')}</p>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {CONCRETE_PLATFORM_OPTIONS.map(platform => <div key={platform.value} className="flex items-center gap-3">
          <Toggle modelValue={!draft.disabled_platforms.includes(platform.value)} disabled={saving || loading}
            aria-label={t('channelMonitorV3.settings.platformToggle', { platform: platform.label })}
            data-testid={`v3-platform-${platform.value}`} onChange={enabled => setPlatform(platform.value, enabled)} />
          <span className="text-sm font-medium text-gray-900 dark:text-white">{platform.label}</span>
        </div>)}
      </div>
    </fieldset> : null}
    {draft ? <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(field => <label key={field.key} className="input-label">
        {t(`channelMonitorV3.settings.${field.key}`)}
        <input className="input mt-2" type="number" required min={field.min} max={field.max} step={field.step || 1}
          value={draft[field.key] as number}
          onChange={event => setDraft(current => current ? { ...current, [field.key]: Number(event.target.value) } : current)} />
      </label>)}
    </div> : <p className="mt-5 text-sm surface-muted">{loading ? t('common.loading') : t('channelMonitorV3.settings.loadFailed')}</p>}
    <div className="mt-6 flex gap-3">
      <button className="btn btn-primary" type="submit" disabled={!draft || saving || loading}>{t('common.save')}</button>
      <button className="btn btn-secondary" type="button" disabled={saving || loading} onClick={() => void load()}>{t('common.refresh')}</button>
    </div>
    </div>
  </form>
}
