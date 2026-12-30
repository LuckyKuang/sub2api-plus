import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { identityEnvironmentHeaders, type IdentityDeclaration } from '@/api/admin/outboundIdentity'

interface Props { declarations: IdentityDeclaration[]
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function IdentityEnvironmentSummary(props: Props) {
  const { t } = useTranslation()
  const fields = props.declarations.filter(field => identityEnvironmentHeaders.includes(field.name))

  return fields.length ? <div className="space-y-2 rounded-lg surface-inset p-3" data-testid="identity-environment-summary">
    <p className="text-sm font-medium">{t('admin.settings.outboundIdentity.environment')}{" · Ubuntu 24.04 · x86_64"}</p>
    <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.environmentGroupHint')}</p>
    <dl className="grid gap-1 text-xs sm:grid-cols-[auto_1fr]">
      {fields.map(field => (
        <Fragment key={field.name}>
          <dt className="font-mono text-gray-500">{field.name}</dt>
          <dd className="break-all font-mono">{field.builtin}</dd>
        </Fragment>
      ))}
    </dl>
  </div> : null
}
