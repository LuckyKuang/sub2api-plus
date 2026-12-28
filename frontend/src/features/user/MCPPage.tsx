import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { mcpAPI, type MCPGrant } from '@/api/mcp'
import { Icon } from '@/components/common/Icon'
import { Button } from '@/components/common/primitives'
import { Dialog } from '@/components/common/overlay'
import { useClipboard } from '@/composables/useClipboard'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { formatDate } from '@/utils/format'
import { supportRequestGeneration, supportTransitioning } from '@/utils/adminSupportContext'
import { useReadOnly } from './components/UserUI'
import { userQueryKey } from './hooks/useUserData'

const errorClass = 'text-sm text-red-600 dark:text-red-400'
const headingClass = 'text-lg font-semibold text-gray-900 dark:text-white'
const descriptionClass = 'mt-1 text-sm text-gray-500 dark:text-gray-400'

function GrantRow({ grant, disabled, onRevoke }: { grant: MCPGrant; disabled: boolean; onRevoke: () => void }) {
  const { t } = useTranslation()
  const active = !grant.revoked_at && !grant.invalidated && Date.parse(grant.expires_at) > Date.now()
  const status = grant.revoked_at ? t('mcp.revoked') : grant.invalidated ? t('mcp.invalidated') : active ? t('mcp.active') : t('mcp.expired')
  return <li data-grant-id={grant.id} className="flex flex-col items-start justify-between gap-3 py-5 first:pt-0 last:pb-0 sm:flex-row sm:gap-4">
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-medium text-gray-900 dark:text-white">{grant.client_name}</span>
        <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-dark-700 dark:text-gray-300">{grant.scope === 'admin' ? t('mcp.adminScope') : t('mcp.userScope')}</span>
        <span className="rounded-md bg-primary-50 px-2 py-0.5 text-xs text-primary-700 dark:bg-primary-900/20 dark:text-primary-300">{grant.read_only ? t('mcp.readOnly') : t('mcp.readWrite')}</span>
        <span className={active ? 'text-xs text-emerald-600 dark:text-emerald-400' : 'text-xs text-gray-500 dark:text-gray-400'}>{status}</span>
      </div>
      <p className="truncate font-mono text-xs text-gray-500 dark:text-gray-400" title={grant.client_id}>{grant.client_id}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <span>{t('mcp.createdAt', { date: formatDate(grant.created_at) })}</span>
        <span>{t('mcp.expiresAt', { date: formatDate(grant.expires_at) })}</span>
        <span>{grant.last_used_at ? t('mcp.lastUsedAt', { date: formatDate(grant.last_used_at) }) : t('mcp.neverUsed')}</span>
      </div>
    </div>
    {!grant.revoked_at && <Button variant="ghost" size="sm" className="shrink-0 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/20"
      aria-label={t('mcp.revoke') + ' ' + grant.client_name} disabled={disabled} onClick={onRevoke}>{t('mcp.revoke')}</Button>}
  </li>
}

export default function MCPPage() {
  const { t } = useTranslation()
  const { copyToClipboard } = useClipboard()
  const readOnly = useReadOnly()
  const client = useQueryClient()
  const grantsKey = userQueryKey('mcp-grants')
  const [target, setTarget] = useState<MCPGrant | null>(null)
  const connection = useQuery({ queryKey: userQueryKey('mcp-connection'), queryFn: () => mcpAPI.getConnectionConfig(), retry: false })
  const grants = useQuery({ queryKey: grantsKey, queryFn: () => mcpAPI.listGrants(), retry: false })
  const endpoint = !connection.isFetching && connection.isSuccess ? connection.data.resource : ''
  const revoke = useMutation({ mutationFn: (id: string) => mcpAPI.revokeGrant(id) })
  const close = () => {
    if (revoke.isPending) return
    setTarget(null)
    revoke.reset()
  }
  const confirm = () => {
    if (!target || readOnly || supportTransitioning.value || grants.isFetching || revoke.isPending) return
    const generation = supportRequestGeneration()
    revoke.mutate(target.id, {
      onSuccess: (_, id) => {
        if (generation !== supportRequestGeneration() || supportTransitioning.value) return
        const revokedAt = new Date().toISOString()
        client.setQueryData<MCPGrant[]>(grantsKey, rows => rows?.map(row => row.id === id ? { ...row, revoked_at: revokedAt } : row))
        setTarget(null)
        useAppStore.getState().showSuccess(t('mcp.revokeSuccess'))
      },
    })
  }
  return <div className="mx-auto max-w-5xl space-y-6">
    <section className="card p-5 sm:p-6" aria-labelledby="mcp-connection-title" aria-busy={connection.isFetching}>
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-primary-50 p-3 text-primary-600 dark:bg-primary-900/20 dark:text-primary-400"><Icon name="mcp" size="lg" /></div>
        <div>
          <h2 id="mcp-connection-title" className={headingClass}>{t('mcp.connectionTitle')}</h2>
          <p className={descriptionClass}>{t('mcp.connectionDescription')}</p>
        </div>
      </div>
      <div className="mt-5">
        <label htmlFor="mcp-endpoint" className="input-label">{t('mcp.endpoint')}</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id="mcp-endpoint" value={endpoint} readOnly className="input min-w-0 flex-1 font-mono text-sm" placeholder={connection.isFetching ? t('mcp.connectionLoading') : ''} />
          <Button variant="secondary" className="shrink-0" data-testid="copy-endpoint" disabled={!endpoint} onClick={() => void copyToClipboard(endpoint)}>{t('mcp.copyEndpoint')}</Button>
        </div>
        {connection.isError && !connection.isFetching && <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="alert" className={errorClass}>{extractApiErrorMessage(connection.error, t('mcp.connectionLoadFailed'))}</p>
          <Button data-testid="retry-connection" variant="secondary" size="sm" onClick={() => void connection.refetch()}>{t('common.refresh')}</Button>
        </div>}
        <ol className="mt-5 list-decimal space-y-2 pl-5 text-sm text-gray-600 dark:text-gray-300">
          <li>{t('mcp.connectStep1')}</li><li>{t('mcp.connectStep2')}</li><li>{t('mcp.connectStep3')}</li>
        </ol>
      </div>
      <p className="mt-5 border-t border-[var(--surface-edge)] pt-4 text-sm text-gray-500 dark:text-gray-400">{t('mcp.capabilities')}</p>
    </section>
    <section className="card" aria-labelledby="mcp-grants-title">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--surface-edge)] p-5 sm:p-6">
        <div className="max-w-xl">
          <h2 id="mcp-grants-title" className={headingClass}>{t('mcp.grantsTitle')}</h2>
          <p className={descriptionClass}>{t('mcp.grantsDescription')}</p>
        </div>
        <Button data-testid="refresh-grants" variant="secondary" disabled={grants.isFetching || revoke.isPending} onClick={() => void grants.refetch()}>{t('common.refresh')}</Button>
      </div>
      <div className="p-5 sm:p-6" aria-busy={grants.isFetching}>
        {grants.isFetching ? <p role="status" className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">{t('mcp.loading')}</p>
          : grants.isError ? <p role="alert" className={errorClass}>{extractApiErrorMessage(grants.error, t('mcp.loadFailed'))}</p>
          : !grants.data?.length ? <p className="rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">{t('mcp.empty')}</p>
          : <ul className="divide-y divide-[var(--surface-edge)]">{grants.data.map(grant =>
            <GrantRow key={grant.id} grant={grant} disabled={readOnly} onRevoke={() => setTarget(grant)} />)}</ul>}
      </div>
    </section>
    <Dialog open={!!target} width="narrow" title={t('mcp.revokeTitle')} onClose={close} closeOnEscape={!revoke.isPending} showCloseButton={!revoke.isPending}
      footer={<div className="flex justify-end gap-3">
        <Button variant="secondary" disabled={revoke.isPending} onClick={close}>{t('common.cancel')}</Button>
        <Button variant="danger" data-testid="confirm-revoke" disabled={readOnly || revoke.isPending || grants.isFetching} onClick={confirm}>
          {revoke.isPending ? t('common.processing') : t('mcp.revoke')}
        </Button>
      </div>}>
      <p className="text-sm text-gray-600 dark:text-gray-300">{t('mcp.revokeConfirm', { name: target?.client_name ?? '' })}</p>
      {revoke.isError && <p role="alert" className={'mt-3 ' + errorClass}>{extractApiErrorMessage(revoke.error, t('mcp.revokeFailed'))}</p>}
    </Dialog>
  </div>
}
