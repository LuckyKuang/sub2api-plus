import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import DetailContentHost from '@/components/common/DetailContentHost'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useSignal } from '@/lib/useSignal'
import { getMyErrorDetail } from '@/api/usage'
import { formatDateTime } from '@/utils/format'
import type { UserErrorRequestDetail } from '@/types'

interface Props {
  embedded?: boolean
  show: boolean
  errorId: number | null
  onClose: () => void
}

function statusClass(code: number) {
  if (code >= 500) return 'badge-danger'
  if (code === 429) return 'badge-warning'
  return 'badge-gray'
}

export default function UserErrorDetailModal({ embedded, show, errorId, onClose }: Props) {
  const { t } = useTranslation()
  const support = useSignal(adminSupportContext)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [detail, setDetail] = useState<UserErrorRequestDetail | null>(null)
  const generation = useRef(0)

  useEffect(() => {
    generation.current += 1
    const seq = generation.current
    if (show && errorId != null) {
      setLoading(true)
      setLoadError(false)
      setDetail(null)
      getMyErrorDetail(errorId).then(
        result => { if (seq === generation.current) setDetail(result) },
        error => {
          console.error('[UserErrorDetailModal] Failed to load error detail:', error)
          if (seq === generation.current) setLoadError(true)
        },
      ).finally(() => { if (seq === generation.current) setLoading(false) })
    } else if (!show) {
      setDetail(null)
      setLoadError(false)
    }
  }, [show, errorId, support?.userId])

  useEffect(() => () => { generation.current += 1 }, [])

  return <DetailContentHost embedded={embedded} show={show} title={t('usage.errors.detail.title')} placement="right" onClose={onClose}>
    {loading ? <div className="flex justify-center py-10">
      <svg className="h-7 w-7 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
      </svg>
    </div> : loadError ? <div className="py-8 text-center text-sm text-red-500">{t('usage.errors.detail.loadFailed')}</div>
      : detail ? <div className="space-y-4 text-sm">
        <div className="modal-section grid grid-cols-2 gap-x-6 gap-y-3">
          <div>
            <span className="font-medium surface-muted">{t('usage.errors.time')}</span>
            <p className="mt-0.5 text-gray-900 dark:text-dark-100">{formatDateTime(detail.created_at)}</p>
          </div>
          <div>
            <span className="font-medium surface-muted">{t('usage.errors.model')}</span>
            <p className="mt-0.5 text-gray-900 dark:text-dark-100">{detail.model || '-'}</p>
          </div>
          <div>
            <span className="font-medium surface-muted">{t('usage.errors.endpoint')}</span>
            <p className="mt-0.5 text-gray-900 dark:text-dark-100">{detail.inbound_endpoint || '-'}</p>
          </div>
          <div>
            <span className="font-medium surface-muted">{t('usage.errors.status')}</span>
            <p className="mt-0.5"><span className={'badge ' + statusClass(detail.status_code)}>{detail.status_code || '-'}</span></p>
          </div>
          <div>
            <span className="font-medium surface-muted">{t('usage.errors.category')}</span>
            <p className="mt-0.5 text-gray-900 dark:text-dark-100">{t('usage.errors.categories.' + detail.category)}</p>
          </div>
          <div>
            <span className="font-medium surface-muted">{t('usage.errors.platform')}</span>
            <p className="mt-0.5 text-gray-900 dark:text-dark-100">{detail.platform || '-'}</p>
          </div>
          {detail.async_task_id && <div>
            <span className="font-medium surface-muted">{t('usage.errors.detail.asyncTaskId')}</span>
            <p className="mt-0.5 break-all font-mono text-gray-900 dark:text-dark-100">{detail.async_task_id}</p>
          </div>}
          {detail.upstream_status_code != null && <div>
            <span className="font-medium surface-muted">{t('usage.errors.detail.upstreamStatus')}</span>
            <p className="mt-0.5 text-gray-900 dark:text-dark-100">{detail.upstream_status_code}</p>
          </div>}
        </div>
        {detail.message && <div className="modal-section">
          <span className="font-medium surface-muted">{t('usage.errors.message')}</span>
          <p className="mt-0.5 break-all text-gray-900 dark:text-dark-100">{detail.message}</p>
        </div>}
        {detail.error_body && <div className="modal-section">
          <span className="font-medium surface-muted">{t('usage.errors.detail.responseBody')}</span>
          <pre className="mt-1 max-h-[40vh] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--surface-edge)] p-3 text-xs text-gray-800 dark:text-dark-200 surface-inset">{detail.error_body}</pre>
        </div>}
      </div> : null}
  </DetailContentHost>
}
