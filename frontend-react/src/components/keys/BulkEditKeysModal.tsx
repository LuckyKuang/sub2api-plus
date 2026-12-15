// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/keys/BulkEditKeysModal.vue
import { useSetup, ref, reactive, computed, watch, useI18n, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { keysAPI } from '@/api'
import { useAppStore } from '@/lib/vueCompatServices'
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

export default function BulkEditKeysModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const quoteFor = (id: number) => props.quotedGroups?.find(group => group.id === id)
    const appStore = useAppStore()
    const submitting = ref(false)
    const pendingKeys = ref<SelectedKey[]>([])
    const failures = ref<Array<{ id: number; name: string; message: string }>>([])
    const enabled = reactive<Record<EditableField, boolean>>({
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
    const groupId = ref<number | null>(null)
    const status = ref<'active' | 'inactive'>('active')
    const limits = reactive<Record<LimitField, string | number>>({
      quota: '', rate_limit_5h: '', rate_limit_1d: '', rate_limit_7d: ''
    })
    const ipLists = reactive<Record<IPField, string>>({ ip_whitelist: '', ip_blacklist: '' })
    const neverExpires = ref(false)
    const expirationDate = ref('')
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
    const groupOptions = computed(() => props.groups.map((group) => ({ value: group.id, label: group.name })))
    const statusOptions = computed(() => [
      { value: 'active', label: t('keys.enable') },
      { value: 'inactive', label: t('keys.disable') }
    ])

    const validationError = computed(() => {
      if (enabled.group_id && !props.groups.some((group) => group.id === groupId.value)) {
        return t('keys.groupRequired')
      }
      for (const { key } of limitFields) {
        if (!enabled[key]) continue
        const value = String(limits[key]).trim()
        if (!value || !Number.isFinite(Number(value)) || Number(value) < 0) {
          return t('keys.bulkEdit.invalidLimit')
        }
      }
      if (enabled.expires_at && !neverExpires.value && !Number.isFinite(Date.parse(expirationDate.value))) {
        return t('keys.bulkEdit.invalidExpiration')
      }
      return ''
    })
    const canSubmit = computed(() =>
      pendingKeys.value.length > 0 && Object.values(enabled).some(Boolean)
      && !validationError.value && !submitting.value
    )

    watch(() => props.show, (show) => {
      if (!show) return
      pendingKeys.value = props.selectedKeys.map(({ id, name }) => ({ id, name }))
      failures.value = []
      for (const field of Object.keys(enabled) as EditableField[]) enabled[field] = false
      for (const { key } of limitFields) limits[key] = ''
      for (const { key } of ipFields) ipLists[key] = ''
      groupId.value = null
      status.value = 'active'
      neverExpires.value = false
      expirationDate.value = ''
    }, { immediate: true })

    const close = () => {
      if (!submitting.value) emit('close')
    }

    const errorMessage = (error: unknown): string => {
      const message = (error as { message?: unknown } | null)?.message
      return typeof message === 'string' && message ? message : t('keys.failedToSave')
    }

    const submit = async () => {
      if (!canSubmit.value) return
      const updates: UpdateApiKeyRequest = {}
      if (enabled.group_id) updates.group_id = groupId.value
      if (enabled.status) updates.status = status.value
      for (const { key } of limitFields) {
        if (enabled[key]) updates[key] = Number(limits[key])
      }
      for (const { key } of ipFields) {
        if (enabled[key]) updates[key] = ipLists[key].split('\n').map((ip) => ip.trim()).filter(Boolean)
      }
      if (enabled.expires_at) {
        updates.expires_at = neverExpires.value ? '' : new Date(expirationDate.value).toISOString()
      }

      submitting.value = true
      try {
        const result = await keysAPI.bulkUpdate(pendingKeys.value.map((key) => key.id), updates)
        failures.value = result.failures.map(({ id, error }) => ({
          id,
          name: pendingKeys.value.find((key) => key.id === id)?.name ?? '',
          message: errorMessage(error)
        }))
        const failedIds = new Set(result.failures.map(({ id }) => id))
        pendingKeys.value = pendingKeys.value.filter((key) => failedIds.has(key.id))
        if (result.succeededIds.length) emit('updated', result.succeededIds)
        if (result.failures.length) {
          appStore.showError(t('keys.bulkEdit.partialFailure', {
            success: result.succeededIds.length, failed: result.failures.length
          }))
        } else {
          appStore.showSuccess(t('keys.bulkEdit.success', { count: result.succeededIds.length }))
          emit('close')
        }
      } catch (error) {
        appStore.showError(errorMessage(error))
      } finally {
        submitting.value = false
      }
    }

    return { t, close, submit, enabled, quoteFor, emit, limitFields, limits, ipFields, ipLists, submitting, canSubmit, pendingKeys, groupOptions, groupId, statusOptions, status, neverExpires, expirationDate, validationError, failures }
  }, props)
  const { t, close, submit, enabled, quoteFor, emit, limitFields, limits, ipFields, ipLists, submitting, canSubmit, pendingKeys, groupOptions, groupId, statusOptions, status, neverExpires, expirationDate, validationError, failures } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('keys.bulkEdit.title')}
              width="normal"
              closeOnEscape={!submitting.value}
              showCloseButton={!submitting.value}
              onClose={close}
              footer={<Fragment><button className="btn btn-secondary" type="button" disabled={submitting.value} onClick={close}>{t('common.cancel')}</button><button className="btn btn-primary" type="submit" form="bulk-edit-keys-form" disabled={!canSubmit.value} data-test="submit">
                  {submitting.value ? t('keys.saving') : t('keys.bulkEdit.apply', { count: pendingKeys.value.length })}
                </button></Fragment>}>
              <form className="space-y-5" id="bulk-edit-keys-form" onSubmit={($event: any) => { $event.preventDefault(); submit($event) }}>
                <div className="surface-subcard space-y-1 px-3.5 py-2.5 text-sm">
                  <p className="font-medium text-gray-900 dark:text-white">{t('keys.bulkEdit.selectedCount', { count: pendingKeys.value.length })}</p>
                  <p className="surface-muted">{t('keys.bulkEdit.hint')}</p>
                </div>
                <fieldset className="space-y-5" disabled={submitting.value}>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input className="checkbox"
                        type="checkbox"
                        data-test="enable-group"
                        checked={chkChecked(enabled.group_id, undefined, undefined)}
                        onChange={($event: any) => { enabled.group_id = chkNext(enabled.group_id, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('keys.groupLabel')}
                    </label>
                    {enabled.group_id ? <Select options={groupOptions.value}
                        placeholder={t('keys.selectGroup')}
                        disabled={submitting.value}
                        aria-label={t('keys.groupLabel')}
                        searchable
                        data-test="group-input"
                        value={groupId.value}
                        onChange={(v: any) => { groupId.value = v }}
                        renderSelected={(__a0: any, __a1: any) => ((({ option }: any) => (<Fragment><span>{option?.label}</span></Fragment>))({ option: __a0 }))}
                        renderOption={(__a0: any, __a1: any) => ((({ option }: any) => (<Fragment><div className="min-w-0 space-y-1">
                            <strong>{option.label}</strong>
                            <GroupRateSummary group={quoteFor(Number(option.value))} loading={props.quotesLoading} failed={props.quotesFailed} compact />
                          </div></Fragment>))({ option: __a0, selected: __a1 }))} /> : null}
                    {enabled.group_id && groupId.value ? <GroupRateSummary group={quoteFor(groupId.value)}
                        loading={props.quotesLoading}
                        failed={props.quotesFailed}
                        onRetry={($event: any) => emit('retryQuotes')} /> : null}
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input className="checkbox"
                        type="checkbox"
                        data-test="enable-status"
                        checked={chkChecked(enabled.status, undefined, undefined)}
                        onChange={($event: any) => { enabled.status = chkNext(enabled.status, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('keys.statusLabel')}
                    </label>
                    {enabled.status ? <Select options={statusOptions.value}
                        disabled={submitting.value}
                        aria-label={t('keys.statusLabel')}
                        data-test="status-input"
                        value={status.value}
                        onChange={(v: any) => { status.value = v }} /> : null}
                  </div>
                  {vFor(limitFields, (field) => (<div className="space-y-2" key={field.key}>
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <input className="checkbox"
                          type="checkbox"
                          data-test={`enable-${field.key}`}
                          checked={chkChecked(enabled[field.key], undefined, undefined)}
                          onChange={($event: any) => { enabled[field.key] = chkNext(enabled[field.key], undefined, $event.target.checked, undefined, undefined) as any }} />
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
                            value={limits[field.key] ?? ''}
                            onChange={($event: any) => { limits[field.key] = toNumber($event.target.value) }} />
                          <p className="input-hint">{t('keys.bulkEdit.limitHint')}</p>
                        </div> : null}
                    </div>))}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input className="checkbox"
                        type="checkbox"
                        data-test="enable-expiration"
                        checked={chkChecked(enabled.expires_at, undefined, undefined)}
                        onChange={($event: any) => { enabled.expires_at = chkNext(enabled.expires_at, undefined, $event.target.checked, undefined, undefined) as any }} />
                      {" "}
                      {t('keys.expiration')}
                    </label>
                    {enabled.expires_at ? <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm">
                          <input className="checkbox"
                            type="checkbox"
                            data-test="never-expires"
                            checked={chkChecked(neverExpires.value, undefined, undefined)}
                            onChange={($event: any) => { neverExpires.value = chkNext(neverExpires.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                          {" "}
                          {t('keys.noExpiration')}
                        </label>
                        {!neverExpires.value ? <DateTimePicker className="input"
                            type="datetime-local"
                            required
                            aria-label={t('keys.expirationDate')}
                            data-test="expiration-input"
                            value={expirationDate.value}
                            onChange={(v: any) => { expirationDate.value = v }} /> : null}
                      </div> : null}
                  </div>
                  {vFor(ipFields, (field) => (<div className="space-y-2" key={field.key}>
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <input className="checkbox"
                          type="checkbox"
                          data-test={`enable-${field.key}`}
                          checked={chkChecked(enabled[field.key], undefined, undefined)}
                          onChange={($event: any) => { enabled[field.key] = chkNext(enabled[field.key], undefined, $event.target.checked, undefined, undefined) as any }} />
                        {" "}
                        {t(field.label)}
                      </label>
                      {enabled[field.key] ? <div>
                          <textarea className="input font-mono text-sm"
                            rows="3"
                            aria-label={t(field.label)}
                            data-test={`${field.key}-input`}
                            value={ipLists[field.key] ?? ''}
                            onChange={($event: any) => { ipLists[field.key] = $event.target.value }}></textarea>
                          <p className="input-hint">{t('keys.bulkEdit.ipHint')}</p>
                        </div> : null}
                    </div>))}
                </fieldset>
                {validationError.value ? <p className="text-sm text-red-600 dark:text-red-400" role="alert">{validationError.value}</p> : null}
                {failures.value.length ? <div className="space-y-2 text-sm text-red-600 dark:text-red-400" role="alert">
                    <p>{t('keys.bulkEdit.failureHint')}</p>
                    <ul className="max-h-40 space-y-1 overflow-y-auto">
                      {vFor(failures.value, (failure) => (<li className="break-words" key={failure.id}>{" #"}{failure.id}{" "}{failure.name}{": "}{failure.message}</li>))}
                    </ul>
                  </div> : null}
              </form>
            </BaseDialog>
    </>
  )
}
