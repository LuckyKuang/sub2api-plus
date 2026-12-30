/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import type { AdminUser, Group, GroupPlatform } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import PlatformIcon from '@/components/common/PlatformIcon'

interface GroupRateConfig {
  groupId: number
  groupName: string
  platform: GroupPlatform
  isExclusive: boolean
  defaultRate: number
  customRate: number | null
  isSelected: boolean
}

interface Props { show: boolean; user: AdminUser | null
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function UserAllowedGroupsModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [groups, setGroups] = useState<Group[]>([])
  const [groupConfigs, setGroupConfigs] = useState<GroupRateConfig[]>([])
  const [originalGroupRates, setOriginalGroupRates] = useState<Record<number, number>>({}) // 记录原始专属倍率，用于检测删除
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [restrictPublicGroups, setRestrictPublicGroups] = useState(false)

  // 分离专属分组和公开分组
  const exclusiveGroups = groups.filter((g) => g.is_exclusive)
  const publicGroups = groups.filter((g) => !g.is_exclusive)

  const exclusiveGroupConfigs = groupConfigs.filter((c) => c.isExclusive)
  const publicGroupConfigs = groupConfigs.filter((c) => !c.isExclusive)

  const load = async () => {
    setLoading(true)
    try {
      const res = await adminAPI.groups.list(1, 1000)
      // 只显示标准类型且活跃的分组
      const activeGroups = res.items.filter((g) => g.subscription_type === 'standard' && g.status === 'active')
      setGroups(activeGroups)

      // 初始化配置
      const user = propsRef.current.user
      const userAllowedGroups = user?.allowed_groups || []
      const userGroupRates = user?.group_rates || {}
      const restrict = user?.restrict_public_groups ?? false
      setRestrictPublicGroups(restrict)

      // 保存原始专属倍率，用于检测删除操作
      setOriginalGroupRates({ ...userGroupRates })

      setGroupConfigs(activeGroups.map((g) => ({
        groupId: g.id,
        groupName: g.name,
        platform: g.platform,
        isExclusive: g.is_exclusive,
        defaultRate: g.rate_multiplier,
        customRate: userGroupRates[g.id] ?? null,
        // 专属分组：检查是否在 allowed_groups 中
        // 公开分组：未开启限制时恒可用；开启后同样以 allowed_groups 为准
        isSelected:
          g.is_exclusive || restrict ? userAllowedGroups.includes(g.id) : true,
      })))
    } catch (error) {
      console.error('Failed to load groups:', error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (props.show && propsRef.current.user) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  const toggleExclusiveGroup = (groupId: number) => {
    setGroupConfigs(current => current.map((c) => c.groupId === groupId && c.isExclusive ? { ...c, isSelected: !c.isSelected } : c))
  }

  const togglePublicGroup = (groupId: number) => {
    setGroupConfigs(current => current.map((c) => c.groupId === groupId && !c.isExclusive ? { ...c, isSelected: !c.isSelected } : c))
  }

  // 关闭限制时把公开分组全部勾回，避免保存出一份"限制已关但只勾了两个"的误导状态。
  const toggleRestrictPublicGroups = () => {
    const next = !restrictPublicGroups
    setRestrictPublicGroups(next)
    if (!next) {
      setGroupConfigs(current => current.map((config) => config.isExclusive ? config : { ...config, isSelected: true }))
    }
  }

  const updateCustomRate = (groupId: number, value: string) => {
    setGroupConfigs(current => current.map((config) => {
      if (config.groupId !== groupId) return config
      if (value === '' || value === null || value === undefined) {
        return { ...config, customRate: null }
      }
      const numValue = parseFloat(value)
      return { ...config, customRate: isNaN(numValue) ? null : numValue }
    }))
  }

  const handleSave = async () => {
    const user = propsRef.current.user
    if (!user) return
    setSubmitting(true)

    try {
      // 构建 allowed_groups：专属分组中被勾选的，以及开启限制后被勾选的公开分组。
      // 未开启限制时不写入公开分组，保持该表"额外授予"的原有语义。
      const allowedGroups = groupConfigs
        .filter((c) => c.isSelected && (c.isExclusive || restrictPublicGroups))
        .map((c) => c.groupId)

      // 构建 group_rates
      // - 有新专属倍率: 设置为该值
      // - 原本有专属倍率但现在被清空: 设置为 null（表示删除）
      const groupRates: Record<number, number | null> = {}
      for (const c of groupConfigs) {
        const hadOriginalRate = originalGroupRates[c.groupId] !== undefined

        if (c.customRate !== null) {
          // 有专属倍率
          groupRates[c.groupId] = c.customRate
        } else if (hadOriginalRate) {
          // 原本有专属倍率，现在被清空，需要显式删除
          groupRates[c.groupId] = null
        }
      }

      await adminAPI.users.update(user.id, {
        allowed_groups: allowedGroups,
        restrict_public_groups: restrictPublicGroups,
        group_rates: Object.keys(groupRates).length > 0 ? groupRates : undefined,
      })

      useAppStore.getState().showSuccess(t('admin.users.groupConfigUpdated'))
      emit('success')
      emit('close')
    } catch (error) {
      console.error('Failed to update user group config:', error)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.users.groupConfig')}
        width="wide"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary px-5" onClick={() => emit('close')}>{t('common.cancel')}</button>
          <button className="btn btn-primary px-6" onClick={handleSave} disabled={submitting}>
            {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg> : null}
            {submitting ? t('common.saving') : t('common.save')}
          </button>
        </div></Fragment>}>
        {props.user ? <div className="space-y-6">
          <div className="flex items-center gap-4 rounded-lg bg-linear-to-r from-primary-50 to-primary-100 p-5 dark:from-primary-900/30 dark:to-primary-800/20">
            <div className="flex h-14 w-14 items-center justify-center rounded-full surface-inset shadow-sm">
              <span className="text-2xl font-semibold text-primary-600 dark:text-primary-400">{props.user.email.charAt(0).toUpperCase()}</span>
            </div>
            <div className="flex-1">
              <p className="text-lg font-semibold text-gray-900 dark:text-white">{props.user.email}</p>
              <p className="mt-1 text-sm surface-muted">{t('admin.users.groupConfigHint', { email: props.user.email })}</p>
            </div>
          </div>
          {loading ? <div className="flex justify-center py-12">
            <svg className="h-10 w-10 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          </div> : <div className="space-y-6">
            {exclusiveGroups.length > 0 ? <div>
              <div className="mb-3 flex items-center gap-2">
                <div className="console-data-mark h-1.5 w-1.5 rounded-full bg-purple-500"></div>
                <h4 className="text-sm font-semibold surface-muted">{t('admin.users.exclusiveGroups')}</h4>
                <span className="text-xs surface-muted">
                  (
                  {exclusiveGroupConfigs.filter(c => c.isSelected).length}
                  /
                  {exclusiveGroupConfigs.length}
                  )
                </span>
              </div>
              <div className="grid gap-3">
                {exclusiveGroupConfigs.map((config) => (<div className={cls("group relative overflow-hidden rounded-lg border-2 p-4 transition-all duration-200", config.isSelected
                  ? 'border-primary-400 bg-primary-50/50 shadow-sm dark:border-primary-500 dark:bg-primary-900/20'
                  : 'border-[var(--surface-edge)] surface-inset hover:border-[var(--surface-edge)] dark:hover:border-dark-500')}
                  key={config.groupId}>
                  <div className="flex items-center gap-4">
                    <div className="shrink-0">
                      <label className="relative flex h-6 w-6 cursor-pointer items-center justify-center">
                        <input className="peer sr-only"
                          type="checkbox"
                          checked={config.isSelected}
                          onChange={() => toggleExclusiveGroup(config.groupId)} />
                        <div className="h-5 w-5 rounded-md border-2 border-[var(--surface-edge)] transition-all peer-checked:border-primary-500 peer-checked:bg-primary-500 peer-checked:dark:border-primary-500">
                          {config.isSelected ? <svg className="h-full w-full text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg> : null}
                        </div>
                      </label>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-semibold text-gray-900 dark:text-white">{config.groupName}</span>
                        <span className="inline-flex items-center rounded-md bg-purple-100/[0.15] px-2 py-0.5 text-xs font-medium text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">{t('admin.groups.exclusive')}</span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-3 text-sm">
                        <span className="inline-flex items-center gap-1 surface-muted"><PlatformIcon platform={config.platform} size="xs" /><span>{config.platform}</span></span>
                        <span className="text-gray-300 dark:text-dark-500">•</span>
                        <span className="surface-muted">
                          {t('admin.users.defaultRate')}
                          {": "}
                          <span className="font-medium surface-muted">{config.defaultRate}x</span>
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <label className="text-sm font-medium surface-muted">{t('admin.users.customRate')}</label>
                      <input className="hide-spinner w-24 rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-2 text-sm font-medium transition-colors focus:border-primary-500 focus:outline-hidden focus:ring-2 focus:ring-primary-500/20"
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={config.customRate ?? ''}
                        onChange={($event: any) => updateCustomRate(config.groupId, ($event.target as HTMLInputElement).value)}
                        placeholder={String(config.defaultRate)} />
                    </div>
                  </div>
                </div>))}
              </div>
            </div> : null}
            {publicGroups.length > 0 ? <div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="console-data-mark h-1.5 w-1.5 rounded-full bg-green-500"></div>
                <h4 className="text-sm font-semibold surface-muted">
                  {restrictPublicGroups ? t('admin.users.publicGroupsRestricted') : t('admin.users.publicGroups')}
                </h4>
                <span className="text-xs surface-muted">({publicGroupConfigs.length})</span>
                <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm surface-muted">
                  <input className="h-4 w-4 cursor-pointer rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                    type="checkbox"
                    checked={restrictPublicGroups}
                    onChange={toggleRestrictPublicGroups} />
                  {" "}
                  {t('admin.users.restrictPublicGroups')}
                </label>
              </div>
              <p className="mb-3 text-xs surface-muted">{t('admin.users.restrictPublicGroupsHint')}</p>
              <div className="grid gap-3">
                {publicGroupConfigs.map((config) => (<div className="relative overflow-hidden rounded-lg border-2 border-green-200 bg-green-50/50 p-4 dark:border-green-800/50 dark:bg-green-900/10"
                  key={config.groupId}>
                  <div className="flex items-center gap-4">
                    <div className="shrink-0">
                      {restrictPublicGroups ? <input className="h-5 w-5 cursor-pointer rounded-md border-2 border-green-400 text-green-600 focus:ring-green-500 dark:border-green-600"
                        type="checkbox"
                        checked={config.isSelected}
                        onChange={() => togglePublicGroup(config.groupId)} /> : <div className="flex h-5 w-5 items-center justify-center rounded-md border-2 border-green-400 bg-green-500 dark:border-green-600 dark:bg-green-600">
                        <svg className="h-full w-full text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg>
                      </div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-semibold text-gray-900 dark:text-white">{config.groupName}</span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-3 text-sm">
                        <span className="inline-flex items-center gap-1 surface-muted"><PlatformIcon platform={config.platform} size="xs" /><span>{config.platform}</span></span>
                        <span className="text-gray-300 dark:text-dark-500">•</span>
                        <span className="surface-muted">
                          {t('admin.users.defaultRate')}
                          {": "}
                          <span className="font-medium surface-muted">{config.defaultRate}x</span>
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <label className="text-sm font-medium surface-muted">{t('admin.users.customRate')}</label>
                      <input className="hide-spinner w-24 rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-2 text-sm font-medium transition-colors focus:border-primary-500 focus:outline-hidden focus:ring-2 focus:ring-primary-500/20"
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={config.customRate ?? ''}
                        onChange={($event: any) => updateCustomRate(config.groupId, ($event.target as HTMLInputElement).value)}
                        placeholder={String(config.defaultRate)} />
                    </div>
                  </div>
                </div>))}
              </div>
            </div> : null}
            {groups.length === 0 ? <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full surface-inset">
                <svg className="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"></path>
                </svg>
              </div>
              <p className="surface-muted">{t('common.noGroupsAvailable')}</p>
            </div> : null}
          </div>}
        </div> : null}
      </BaseDialog>
    </>
  )
}
