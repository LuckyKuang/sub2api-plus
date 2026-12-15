import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import groupsAPI, { type GroupRateMultiplierEntry } from '@/api/admin/groups'
import { ConfirmDialog } from '@/components/common/overlay'
import { Button, Input } from '@/components/common/primitives'
import { DataTable } from './AdminUI'
import { useAdminMutation, useAdminQuery, useAssistance } from './hooks'

export function GroupRateOverridesPanel({ groupId }: { groupId: number | null }) {
  const { t } = useTranslation()
  const { readOnly } = useAssistance()
  const [rates, setRates] = useState<Record<number, string>>({})
  const [rpms, setRpms] = useState<Record<number, string>>({})
  const [clear, setClear] = useState<'rates' | 'rpms' | null>(null)
  const queryKey = ['admin-group-rate-overrides', groupId] as const
  const entries = useAdminQuery<GroupRateMultiplierEntry[]>(queryKey, () => groupsAPI.getGroupRateMultipliers(groupId!), groupId != null)
  useEffect(() => {
    setRates(Object.fromEntries((entries.data ?? []).map(row => [row.user_id, row.rate_multiplier == null ? '' : String(row.rate_multiplier)])))
    setRpms(Object.fromEntries((entries.data ?? []).map(row => [row.user_id, row.rpm_override == null ? '' : String(row.rpm_override)])))
  }, [entries.data])
  const saveRates = useAdminMutation({ mutate: (items: Array<{ user_id: number; rate_multiplier: number }>) => groupsAPI.batchSetGroupRateMultipliers(groupId!, items), successMessage: t('adminConsole.groupRateOverridesSaved', { defaultValue: 'Group rate overrides saved' }) })
  const saveRpms = useAdminMutation({ mutate: (items: Array<{ user_id: number; rpm_override: number }>) => groupsAPI.batchSetGroupRPMOverrides(groupId!, items), successMessage: t('adminConsole.groupRpmOverridesSaved', { defaultValue: 'Group RPM overrides saved' }) })
  const clearAll = useAdminMutation({ mutate: (kind: 'rates' | 'rpms') => kind === 'rates' ? groupsAPI.clearGroupRateMultipliers(groupId!) : groupsAPI.clearGroupRPMOverrides(groupId!), successMessage: t('adminConsole.groupOverridesCleared', { defaultValue: 'Group overrides cleared' }), onSuccess: () => setClear(null) })
  const rateDiffs = (entries.data ?? []).filter(row => rates[row.user_id] !== (row.rate_multiplier == null ? '' : String(row.rate_multiplier)))
  const rpmDiffs = (entries.data ?? []).filter(row => rpms[row.user_id] !== (row.rpm_override == null ? '' : String(row.rpm_override)))
  const changedRates = rateDiffs.filter(row => rates[row.user_id] !== '').map(row => ({ user_id: row.user_id, rate_multiplier: Number(rates[row.user_id]) })).filter(row => Number.isFinite(row.rate_multiplier) && row.rate_multiplier >= 0)
  const changedRpms = rpmDiffs.filter(row => rpms[row.user_id] !== '').map(row => ({ user_id: row.user_id, rpm_override: Number(rpms[row.user_id]) })).filter(row => Number.isSafeInteger(row.rpm_override) && row.rpm_override >= 0)
  const invalidRates = rateDiffs.length !== changedRates.length
  const invalidRpms = rpmDiffs.length !== changedRpms.length
  return <div className="space-y-4">
    <DataTable rows={entries.data ?? []} loading={entries.isLoading} rowKey={row => row.user_id} columns={[
      { key: 'user', header: t('common.user', { defaultValue: 'User' }), render: row => <div><p>{row.user_name || row.user_email}</p><p className="text-xs surface-muted">{row.user_email}</p></div> },
      { key: 'rate', header: t('adminConsole.rateMultiplier', { defaultValue: 'Rate multiplier' }), render: row => <Input aria-label={`Rate for ${row.user_email}`} type="number" min="0" step="0.1" value={rates[row.user_id] ?? ''} disabled={readOnly || saveRates.isPending} onChange={value => setRates(current => ({ ...current, [row.user_id]: value }))} hint="Blank keeps the current value. Use Clear all to restore defaults; zero is explicit." /> },
      { key: 'rpm', header: t('adminConsole.rpmOverride', { defaultValue: 'RPM override' }), render: row => <Input aria-label={`RPM for ${row.user_email}`} type="number" min="0" step="1" value={rpms[row.user_id] ?? ''} disabled={readOnly || saveRpms.isPending} onChange={value => setRpms(current => ({ ...current, [row.user_id]: value }))} hint="Blank inherits the group default; zero is explicit." /> },
    ]} />
    {entries.error && <p role="alert" className="text-red-600">{entries.error.message}</p>}
    <div className="flex flex-wrap gap-2"><Button loading={saveRates.isPending} disabled={readOnly || !changedRates.length || invalidRates} onClick={() => saveRates.mutate(changedRates)}>{t('adminConsole.saveRateChanges', { defaultValue: 'Save rate changes' })}</Button><Button loading={saveRpms.isPending} disabled={readOnly || !changedRpms.length || invalidRpms} onClick={() => saveRpms.mutate(changedRpms)}>{t('adminConsole.saveRpmChanges', { defaultValue: 'Save RPM changes' })}</Button><Button variant="secondary" disabled={readOnly || clearAll.isPending} onClick={() => setClear('rates')}>{t('adminConsole.clearAllRates', { defaultValue: 'Clear all rates' })}</Button><Button variant="secondary" disabled={readOnly || clearAll.isPending} onClick={() => setClear('rpms')}>{t('adminConsole.clearAllRpmOverrides', { defaultValue: 'Clear all RPM overrides' })}</Button></div>
    <ConfirmDialog open={clear != null} onClose={() => setClear(null)} title={t('adminConsole.clearGroupOverrides', { defaultValue: 'Clear group overrides' })} message={clear === 'rates' ? t('adminConsole.clearEveryUserRateMultiplierForThis', { defaultValue: 'Clear every user rate multiplier for this group? RPM overrides are preserved.' }) : t('adminConsole.clearEveryUserRpmOverrideForThis', { defaultValue: 'Clear every user RPM override for this group? Rate multipliers are preserved.' })} danger confirmText="Clear overrides" loading={clearAll.isPending} onConfirm={() => clear && clearAll.mutate(clear)} />
  </div>
}
