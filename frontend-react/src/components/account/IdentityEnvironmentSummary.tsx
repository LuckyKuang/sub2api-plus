/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/account/IdentityEnvironmentSummary.vue
import { useSetup, computed, useI18n, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { identityEnvironmentHeaders, type IdentityDeclaration } from '@/api/admin/outboundIdentity'

interface Props { declarations: IdentityDeclaration[] 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function IdentityEnvironmentSummary(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()
    const fields = computed(() => props.declarations.filter(field => identityEnvironmentHeaders.includes(field.name)))

    return { t, fields }
  }, props)
  const { t, fields } = $s
  return (
    <>
      {fields.value.length ? <div className="space-y-2 rounded-lg surface-inset p-3" data-testid="identity-environment-summary">
                <p className="text-sm font-medium">{t('admin.settings.outboundIdentity.environment')}{" · Ubuntu 24.04 · x86_64"}</p>
                <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.environmentGroupHint')}</p>
                <dl className="grid gap-1 text-xs sm:grid-cols-[auto_1fr]">
                  {vFor(fields.value, (field) => (<Fragment key={field.name}><dt className="font-mono text-gray-500">{field.name}</dt><dd className="break-all font-mono">{field.builtin}</dd></Fragment>))}
                </dl>
              </div> : null}
    </>
  )
}
