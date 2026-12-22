import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Select } from '@/components/common/Select'

/** Port of components/admin/group/GroupModelRateLink.vue. */
export function GroupModelRateLink({ groups }: { groups: Array<{ id: number; name: string }> }) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<number | null>(null)
  useEffect(() => {
    setSelected(current => groups.some(group => group.id === current) ? current : groups.length === 1 ? groups[0]!.id : null)
  }, [groups])
  const options = groups.map(group => ({ value: group.id, label: group.name }))
  return <div className="mt-3 space-y-2 rounded-lg surface-inset p-3">
    <p className="text-xs surface-muted">{t('billingRates.editor.sharedPriceHint')}</p>
    <div className="flex flex-wrap items-center gap-2">
      <Select value={selected} options={options} placeholder={t('billingRates.editor.selectBoundGroup')} className="min-w-0 flex-1" searchable onChange={next => setSelected(next === null ? null : Number(next))} />
      {selected && <Link to={{ pathname: '/admin/groups', search: `?edit_group_id=${selected}` }} target="_blank" rel="noopener" className="btn btn-secondary btn-sm">{t('billingRates.editor.openGroupRates')}</Link>}
    </div>
  </div>
}
