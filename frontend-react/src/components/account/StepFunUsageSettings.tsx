/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/StepFunUsageSettings.vue
import { useSetup, computed, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { STEP_FUN_PLAN_CN_BASE, stepFunUsageQueryMode } from './credentialsBuilder'
import { Select } from '@/components/common/Select'

export default function StepFunUsageSettings(props: any) {
  const $s = useSetup((props: any) => {


    const model = computed<string>({ get: () => props.modelValue ?? '', set: value => { props.onUpdateModelValue?.(value) } })
    const { t } = useI18n()
    const options = computed(() => [
      { value: '', label: t('admin.accounts.cnProviders.stepfun.usageNotConfigured') },
      { value: 'manual', label: t('admin.accounts.cnProviders.stepfun.usageManual') },
      { value: 'auto', label: t('admin.accounts.cnProviders.stepfun.usageAuto') }
    ])

    return { t, model, options }
  }, props)
  const { t, model, options } = $s
  return (
    <>
      <div className={cls(props.className)}>
              <label className="input-label">{t('admin.accounts.cnProviders.stepfun.usageQuery')}</label>
              <Select value={model.value}
                options={options.value}
                searchable={false}
                aria-label={t('admin.accounts.cnProviders.stepfun.usageQuery')}
                data-test="stepfun-usage-query"
                onChange={($event: any) => { model.value = stepFunUsageQueryMode($event) }} />
              <p className="input-hint break-all">{"GET "}{STEP_FUN_PLAN_CN_BASE}/usage</p>
              {model.value === 'auto' ? <p className="input-hint">{t('admin.accounts.cnProviders.stepfun.usageAutoHint')}</p> : null}
            </div>
    </>
  )
}
