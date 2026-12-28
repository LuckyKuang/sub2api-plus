import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { paymentAPI } from '@/api/payment'

/** Port of frontend/src/views/user/RedeemShopView.vue. */
export default function RedeemShopPage() {
  const { t } = useTranslation()
  const checkout = useQuery({
    queryKey: ['payment', 'checkout', 'redeem-shop'],
    queryFn: async () => (await paymentAPI.getCheckoutInfo()).data,
  })
  const data = checkout.data
  const url = data?.redeem_purchase_enabled && data.redeem_purchase_mode === 'iframe' && data.redeem_purchase_url ? data.redeem_purchase_url : ''
  const error = checkout.isError || (checkout.isSuccess && !url)
  return <div className="space-y-4">
    <div className="card flex flex-wrap items-center gap-3 p-3">
      <Link to="/purchase" className="btn btn-secondary">{t('featureExtensions.backPurchase')}</Link>
      <Link to="/redeem" className="btn btn-secondary">{t('featureExtensions.redeemLink')}</Link>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">{t('featureExtensions.openNewTab')}</a>}
    </div>
    {error
      ? <div role="alert" className="card p-8 text-center text-sm text-red-600 dark:text-red-400">{t('featureExtensions.purchaseUnavailable')}</div>
      : !url
        ? <div className="card p-8 text-center text-sm surface-muted">{t('common.loading')}</div>
        : <iframe src={url} title={t('featureExtensions.purchaseTitle')} referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          className="card workspace-shell h-[75vh] w-full" />}
  </div>
}
