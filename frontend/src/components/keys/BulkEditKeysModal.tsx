/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { keysAPI } from '@/api'
import { useAppStore } from '@/stores/app'
import type { CatalogGroup } from '@/api/channels'
import type { ApiKey, Group, UpdateApiKeyRequest } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import GroupRateSummary from '@/components/keys/GroupRateSummary'
import { DateTimePicker } from '@/components/common/DateTimePicker'

type SelectedKey = Pick<ApiKey, 'id' | 'name'>

type LimitField = 'quota' | 'rate_limit_5h' | 'rate_limit_1d' | 'rate_limit_7d'

type IPField = 'ip_whitelist' | 'ip_blacklist'

type EditableField = LimitField | IPField | 'group_id' | 'status' | 'expires_at'

interface Props {
  show: boolean
  selectedKeys: SelectedKey[]
  groups: Group[]
  quotedGroups?: CatalogGroup[]
  quotesLoading?: boolean
  quotesFailed?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const limitFields: Array<{ key: LimitField; label: string }> = [
  { key: 'quota', label: 'keys.quotaAmount' },
  { key: 'rate_limit_5h', label: 'keys.rateLimit5h' },
  { key: 'rate_limit_1d', label: 'keys.rateLimit1d' },
  { key: 'rate_limit_7d', label: 'keys.rateLimit7d' }
]
const ipFields: Array<{ key: IPField; label: string }> = [
  { key: 'ip_whitelist', label: 'keys.ipWhitelist' },
  { key: 'ip_blacklist', label: 'keys.ipBlacklist' }
]

const emptyEnabled = (): Record<EditableField, boolean> => ({
  group_id: false,
  status: false,
  quota: false,
  rate_limit_5h: false,
  rate_limit_1d: false,
  rate_limit_7d: false,
  expires_at: false,
  ip_whitelist: false,
  ip_blacklist: false
})

export default function BulkEditKeysModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const quoteFor = (id: number) => props.quotedGroups?.find(group => group.id === id)
  const [submitting, setSubmitting] = useState(false)
  const [pendingKeys, setPendingKeys] = useState<SelectedKey[]>([])
  const [failures, setFailures] = useState<Array<{ id: number; name: string; message: string }>>([])
  const [enabled, setEnabled] = useState<Record<EditableField, boolean>>(emptyEnabled)
  const [groupId, setGroupId] = useState<number | null>(null)
  const [status, setStatus] = useState<'active' | 'inactive'>('active')
  const [limits, setLimits] = useState<Record<LimitField, string | number>>({
    quota: '', rate_limit_5h: '', rate_limit_1d: '', rate_limit_7d: ''
  })
  const [ipLists, setIpLists] = useState<Record<IPField, string>>({ ip_whitelist: '', ip_blacklist: '' })
  const [neverExpires, setNeverExpires] = useState(false)
  const [expirationDate, setExpirationDate] = useState('')

  const groupOptions = props.groups.map((group) => ({ value: group.id, label: group.name }))
  const statusOptions = [
    { value: 'active', label: t('keys.enable') },
    { value: 'inactive', label: t('keys.disable') }
  ]

  const validationError = (() => {
    if (enabled.group_id && !props.groups.some((group) => group.id === groupId)) {
      return t('keys.groupRequired')
    }
    for (const { key } of limitFields) {
      if (!enabled[key]) continue
      const value = String(limits[key]).trim()
      if (!value || !Number.isFinite(Number(value)) || Number(value) < 0) {
        return t('keys.bulkEdit.invalidLimit')
      }
    }
    if (enabled.expires_at && !neverExpires && !Number.isFinite(Date.parse(expirationDate))) {
      return t('keys.bulkEdit.invalidExpiration')
    }
    return ''
  })()
  const canSubmit = pendingKeys.length > 0 && Object.values(enabled).some(Boolean)
    && !validationError && !submitting

  useEffect(() => {
    if (!props.show) return
    setPendingKeys(propsRef.current.selectedKeys.map(({ id, name }) => ({ id, name })))
    setFailures([])
    setEnabled(emptyEnabled())
    setLimits({ quota: '', rate_limit_5h: '', rate_limit_1d: '', rate_limit_7d: '' })
    setIpLists({ ip_whitelist: '', ip_blacklist: '' })
    setGroupId(null)
    setStatus('active')
    setNeverExpires(false)
    setExpirationDate('')
  }, [props.show])

  const close = () => {
    if (!submitting) emit('close')
  }

  const errorMessage = (error: unknown): string => {
    const message = (error as { message?: unknown } | null)?.message
    return typeof message === 'string' && message ? message : t('keys.failedToSave')
  }

  const submit = async () => {
    if (!canSubmit) return
    const currentKeys = pendingKeys
    const updates: UpdateApiKeyRequest = {}
    if (enabled.group_id) updates.group_id = groupId
    if (enabled.status) updates.status = status
    for (const { key } of limitFields) {
      if (enabled[key]) updates[key] = Number(limits[key])
    }
    for (const { key } of ipFields) {
      if (enabled[key]) updates[key] = ipLists[key].split('\n').map((ip) => ip.trim()).filter(Boolean)
    }
    if (enabled.expires_at) {
      updates.expires_at = neverExpires ? '' : new Date(expirationDate).toISOString()
    }

    setSubmitting(true)
    try {
      const result = await keysAPI.bulkUpdate(currentKeys.map((key) => key.id), updates)
      setFailures(result.failures.map(({ id, error }) => ({
        id,
        name: currentKeys.find((key) => key.id === id)?.name ?? '',
        message: errorMessage(error)
      })))
      const failedIds = new Set(result.failures.map(({ id }) => id))
      setPendingKeys(current => current.filter((key) => failedIds.has(key.id)))
      if (result.succeededIds.length) emit('updated', result.succeededIds)
      if (result.failures.length) {
        useAppStore.getState().showError(t('keys.bulkEdit.partialFailure', {
          success: result.succeededIds.length, failed: result.failures.length
        }))
      } else {
        useAppStore.getState().showSuccess(t('keys.bulkEdit.success', { count: result.succeededIds.length }))
        emit('close')
      }
    } catch (error) {
      useAppStore.getState().showError(errorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('keys.bulkEdit.title')}
        width="normal"
        closeOnEscape={!submitting}
        showCloseButton={!submitting}
        onClose={close}
        footer={<Fragment><button className="btn btn-secondary" type="button" disabled={submitting} onClick={close}>{t('common.cancel')}</button><button className="btn btn-primary" type="submit" form="bulk-edit-keys-form" disabled={!canSubmit} data-test="submit">
          {submitting ? t('keys.saving') : t('keys.bulkEdit.apply', { count: pendingKeys.length })}
        </button></Fragment>}>
        <form className="space-y-4" id="bulk-edit-keys-form" onSubmit={event => { event.preventDefault(); submit() }}>
          <section className="modal-section tone-indigo bg-linear-to-br from-indigo-500/[0.06] to-transparent">
            <p className="modal-section-title">{t('keys.bulkEdit.selectedCount', { count: pendingKeys.length })}</p>
            <p className="text-sm surface-muted">{t('keys.bulkEdit.hint')}</p>
          </section>
          <fieldset className="modal-section min-w-0" disabled={submitting}>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input className="checkbox"
                  type="checkbox"
                  data-test="enable-group"
                  checked={enabled.group_id}
                  onChange={($event: any) => { const checked = $event.target.checked; setEnabled(prev => ({ ...prev, group_id: checked })) }} />
                {" "}
                {t('keys.groupLabel')}
              </label>
              {enabled.group_id ? <Select options={groupOptions}
                placeholder={t('keys.selectGroup')}
                disabled={submitting}
                aria-label={t('keys.groupLabel')}
                searchable
                data-test="group-input"
                value={groupId}
                onChange={v => setGroupId(v as number | null)}
                renderSelected={option => option?.label}
                renderOption={option => (<div className="min-w-0 space-y-1">
                  <strong>{option.label}</strong>
                  <GroupRateSummary group={quoteFor(Number(option.value))} loading={props.quotesLoading} failed={props.quotesFailed} compact />
                </div>)} /> : null}
              {enabled.group_id && groupId ? <GroupRateSummary group={quoteFor(groupId)}
                loading={props.quotesLoading}
                failed={props.quotesFailed}
                onRetry={() => emit('retryQuotes')} /> : null}
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input className="checkbox"
                  type="checkbox"
                  data-test="enable-status"
                  checked={enabled.status}
                  onChange={($event: any) => { const checked = $event.target.checked; setEnabled(prev => ({ ...prev, status: checked })) }} />
                {" "}
                {t('keys.statusLabel')}
              </label>
              {enabled.status ? <Select options={statusOptions}
                disabled={submitting}
                aria-label={t('keys.statusLabel')}
                data-test="status-input"
                value={status}
                onChange={v => setStatus(v as 'active' | 'inactive')} /> : null}
            </div>
            {limitFields.map((field) => (<div className="space-y-2" key={field.key}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input className="checkbox"
                  type="checkbox"
                  data-test={`enable-${field.key}`}
                  checked={enabled[field.key]}
                  onChange={($event: any) => { const checked = $event.target.checked; setEnabled(prev => ({ ...prev, [field.key]: checked })) }} />
                {" "}
                {t(field.label)}
              </label>
              {enabled[field.key] ? <div>
                <input className="input"
                  type="number"
                  min="0"
                  step="any"
                  required
                  aria-label={t(field.label)}
                  data-test={`${field.key}-input`}
                  value={limits[field.key] === '' ? '' : Number(limits[field.key])}
                  onChange={($event: any) => { const raw = ($event.target as HTMLInputElement).value; setLimits(prev => ({ ...prev, [field.key]: raw === '' ? '' : Number(raw) })) }} />
                <p className="input-hint">{t('keys.bulkEdit.limitHint')}</p>
              </div> : null}
            </div>))}
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input className="checkbox"
                  type="checkbox"
                  data-test="enable-expiration"
                  checked={enabled.expires_at}
                  onChange={($event: any) => { const checked = $event.target.checked; setEnabled(prev => ({ ...prev, expires_at: checked })) }} />
                {" "}
                {t('keys.expiration')}
              </label>
              {enabled.expires_at ? <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input className="checkbox"
                    type="checkbox"
                    data-test="never-expires"
                    checked={neverExpires}
                    onChange={($event: any) => setNeverExpires($event.target.checked)} />
                  {" "}
                  {t('keys.noExpiration')}
                </label>
                {!neverExpires ? <DateTimePicker className="input"
                  type="datetime-local"
                  required
                  aria-label={t('keys.expirationDate')}
                  data-test="expiration-input"
                  value={expirationDate}
                  onChange={(v: any) => setExpirationDate(v)} /> : null}
              </div> : null}
            </div>
            {ipFields.map((field) => (<div className="space-y-2" key={field.key}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input className="checkbox"
                  type="checkbox"
                  data-test={`enable-${field.key}`}
                  checked={enabled[field.key]}
                  onChange={($event: any) => { const checked = $event.target.checked; setEnabled(prev => ({ ...prev, [field.key]: checked })) }} />
                {" "}
                {t(field.label)}
              </label>
              {enabled[field.key] ? <div>
                <textarea className="input font-mono text-sm"
                  rows={3}
                  aria-label={t(field.label)}
                  data-test={`${field.key}-input`}
                  value={ipLists[field.key] ?? ''}
                  onChange={($event: any) => { const value = $event.target.value; setIpLists(prev => ({ ...prev, [field.key]: value })) }}></textarea>
                <p className="input-hint">{t('keys.bulkEdit.ipHint')}</p>
              </div> : null}
            </div>))}
          </fieldset>
          {validationError ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{validationError}</p> : null}
          {failures.length ? <div className="space-y-2 text-sm text-red-600 dark:text-red-400" role="alert">
            <p>{t('keys.bulkEdit.failureHint')}</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {failures.map((failure) => (<li className="break-words" key={failure.id}>{" #"}{failure.id}{" "}{failure.name}{": "}{failure.message}</li>))}
            </ul>
          </div> : null}
        </form>
      </BaseDialog>
    </>
  )
}
