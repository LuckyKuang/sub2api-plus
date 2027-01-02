import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { STEP_FUN_PLAN_CN_BASE, stepFunUsageQueryMode } from './credentialsBuilder'
import { Select } from '@/components/common/Select'

export default function StepFunUsageSettings(props: any) {
  const { t } = useTranslation()
  const model: string = props.modelValue ?? ''
  const options = [
    { value: '', label: t('admin.accounts.cnProviders.stepfun.usageNotConfigured') },
    { value: 'manual', label: t('admin.accounts.cnProviders.stepfun.usageManual') },
    { value: 'auto', label: t('admin.accounts.cnProviders.stepfun.usageAuto') }
  ]

  return (
    <div className={cls(props.className)}>
      <label className="input-label">{t('admin.accounts.cnProviders.stepfun.usageQuery')}</label>
      <Select value={model}
        options={options}
        searchable={false}
        aria-label={t('admin.accounts.cnProviders.stepfun.usageQuery')}
        data-test="stepfun-usage-query"
        onChange={($event: any) => { props.onUpdateModelValue?.(stepFunUsageQueryMode($event)) }} />
      <p className="input-hint break-all">{"GET "}{STEP_FUN_PLAN_CN_BASE}/usage</p>
      {model === 'auto' ? <p className="input-hint">{t('admin.accounts.cnProviders.stepfun.usageAutoHint')}</p> : null}
    </div>
  )
}
