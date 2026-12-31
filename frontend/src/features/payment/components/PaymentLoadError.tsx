import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'

export function PaymentLoadError({ title, message, workspace }: { title: string; message: string; workspace?: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return <div role="alert" className={'card state-card' + (workspace ? ' workspace-shell' : '')}>
    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-xl bg-linear-to-br from-rose-400 to-rose-600 text-white shadow-lg shadow-rose-500/25">
      <Icon name="exclamationCircle" size="xl" />
    </div>
    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h3>
    <p className="mt-2 text-sm surface-muted">{message}</p>
    <Button className="mt-6" onClick={() => navigate('/purchase')}>{t('payment.result.backToRecharge')}</Button>
  </div>
}
