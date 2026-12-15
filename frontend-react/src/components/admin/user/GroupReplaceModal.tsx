/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/GroupReplaceModal.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor, looseEq } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { AdminUser, AdminGroup } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'

interface Props {
  show: boolean
  user: AdminUser | null
  oldGroup: { id: number; name: string } | null
  allGroups: AdminGroup[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function GroupReplaceModal(props: Props) {
  const $s = useSetup((props: Props) => {


    interface Props {
      show: boolean
      user: AdminUser | null
      oldGroup: { id: number; name: string } | null
      allGroups: AdminGroup[]
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const appStore = useAppStore()

    const selectedGroupId = ref<number | null>(null)
    const submitting = ref(false)

    // 可选的专属标准分组（排除当前 oldGroup）
    const availableGroups = computed(() => {
      if (!props.oldGroup) return []
      return props.allGroups.filter(
        g => g.status === 'active' && g.is_exclusive && g.subscription_type === 'standard' && g.id !== props.oldGroup!.id
      )
    })

    watch(() => props.show, (v) => {
      if (v) {
        selectedGroupId.value = null
      }
    })

    const handleReplace = async () => {
      if (!props.user || !props.oldGroup || !selectedGroupId.value) return
      submitting.value = true

      try {
        const result = await adminAPI.users.replaceGroup(props.user.id, props.oldGroup.id, selectedGroupId.value)
        appStore.showSuccess(t('admin.users.replaceGroupSuccess', { count: result.migrated_keys }))
        emit('success')
        emit('close')
      } catch (error) {
        console.error('Failed to replace group:', error)
      } finally {
        submitting.value = false
      }
    }

    return { t, handleReplace, selectedGroupId, submitting, availableGroups }
  }, props)
  const { t, handleReplace, selectedGroupId, submitting, availableGroups } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.replaceGroupTitle')}
              width="narrow"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary px-5" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                  <button className="btn btn-primary px-6" onClick={handleReplace} disabled={!selectedGroupId.value || submitting.value}>
                    {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting.value ? t('common.saving') : t('admin.users.replaceGroupConfirm')}
                  </button>
                </div></Fragment>}>
              {props.oldGroup ? <div className="space-y-4">
                  <p className="text-sm surface-muted">{t('admin.users.replaceGroupHint', { old: props.oldGroup.name })}</p>
                  <div className="rounded-lg border border-[var(--surface-edge)] surface-inset p-3">
                    <div className="flex items-center gap-2">
                      <Icon className="text-purple-500" name="shield" size="sm" />
                      <span className="font-medium text-gray-900 dark:text-white">{props.oldGroup.name}</span>
                      <Icon className="ml-auto text-gray-400" name="arrowRight" size="sm" />
                      {selectedGroupId.value ? <span className="font-medium text-primary-600 dark:text-primary-400">{availableGroups.value.find(g => g.id === selectedGroupId.value)?.name}</span> : <span className="text-sm surface-muted">?</span>}
                    </div>
                  </div>
                  {availableGroups.value.length > 0 ? <div className="max-h-64 space-y-2 overflow-y-auto">
                      {vFor(availableGroups.value, (group) => (<label className={cls("flex cursor-pointer items-center gap-3 rounded-lg border-2 p-3 transition-all", selectedGroupId.value === group.id
                  ? 'border-primary-400 bg-primary-50/50 dark:border-primary-500 dark:bg-primary-900/20'
                  : 'border-[var(--surface-edge)] hover:border-[var(--surface-edge)] dark:hover:border-dark-500')}
                          key={group.id}>
                          <input className="sr-only"
                            type="radio"
                            value={group.id}
                            checked={looseEq(selectedGroupId.value, group.id)}
                            onChange={() => { selectedGroupId.value = group.id }} />
                          <div className={cls("flex h-5 w-5 items-center justify-center rounded-full border-2 transition-all", selectedGroupId.value === group.id
                    ? 'border-primary-500 bg-primary-500'
                    : 'border-[var(--surface-edge)]')}>
                            {selectedGroupId.value === group.id ? <div className="console-data-mark h-2 w-2 rounded-full bg-white"></div> : null}
                          </div>
                          <div className="flex-1">
                            <span className="font-medium text-gray-900 dark:text-white">{group.name}</span>
                            <span className="ml-2 text-xs surface-muted">{group.platform}</span>
                          </div>
                        </label>))}
                    </div> : <div className="py-6 text-center text-sm surface-muted">{t('admin.users.noOtherGroups')}</div>}
                </div> : null}
            </BaseDialog>
    </>
  )
}
