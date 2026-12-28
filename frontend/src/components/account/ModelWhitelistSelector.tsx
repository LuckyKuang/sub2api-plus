/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/account/ModelWhitelistSelector.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { useEffect, useImperativeHandle, useRef, type CSSProperties } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { accountsAPI } from '@/api/admin/accounts'
import type { SyncUpstreamPreviewParams } from '@/api/admin/accounts'
import { cnOAuthModels } from '@/api/admin/cnOAuth'
import { useClipboard } from '@/lib/vueCompatServices'
import { allModels, getModelsByPlatform } from '@/composables/useModelWhitelist'
import { supportsUpstreamModelSync } from '@/constants/platformCatalog'
import { extractApiErrorMessage } from '@/utils/apiError'
import ModelIcon from '@/components/common/ModelIcon'
import { Icon } from '@/components/common/Icon'

interface Props {
  modelValue: string[]
  modelMappings?: { from: string; to: string }[]
  platform?: string
  platforms?: string[]
  accountId?: number
  oauthSessionId?: string
  syncCredentials?: {
    platform: string
    type: string
    base_url?: string
    api_key: string
  }
  showSyncButton?: boolean
  /** Models the account's upstream catalogue reports; keeps the fill button
   *  honest when a provider ships a model the bundled preset list lacks. */
  upstreamModels?: string[]
  style?: CSSProperties

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ModelWhitelistSelector(rawProps: Props) {
  const props = withDefaults(rawProps, { showSyncButton: true, upstreamModels: () => [] })
  const lifecycle = useRef({ generation: 0, active: true })
  useEffect(() => {
    const current = lifecycle.current
    current.active = true
    return () => { current.active = false; current.generation++ }
  }, [])
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const appStore = useAppStore()
    const { copyToClipboard } = useClipboard()

    const showDropdown = ref(false)
    const searchQuery = ref('')
    const customModel = ref('')
    const isComposing = ref(false)
    const isSyncingUpstream = ref(false)
    const discoveredModels = ref<string[]>([])
    watch(() => [props.accountId, props.platform, props.platforms?.join(','), props.oauthSessionId,
      props.syncCredentials?.platform, props.syncCredentials?.type, props.syncCredentials?.base_url, props.syncCredentials?.api_key], () => {
      lifecycle.current.generation++
      discoveredModels.value = []
      isSyncingUpstream.value = false
    })

    const normalizedPlatforms = computed(() => {
      const rawPlatforms =
        props.platforms && props.platforms.length > 0
          ? props.platforms
          : props.platform
            ? [props.platform]
            : []

      return Array.from(
        new Set(
          rawPlatforms
            .map(platform => platform?.trim())
            .filter((platform): platform is string => Boolean(platform))
        )
      )
    })

    const canSyncUpstream = computed(() => {
      if (props.platform === 'stepfun' && props.oauthSessionId) return true
      if (props.accountId) {
        if (normalizedPlatforms.value.length === 0) return true
        return normalizedPlatforms.value.some(supportsUpstreamModelSync)
      }
      if (props.syncCredentials) {
        return supportsUpstreamModelSync(props.syncCredentials.platform)
      }
      return false
    })

    const availableOptions = computed(() => {
      const allowedModels = new Set<string>()
      for (const platform of normalizedPlatforms.value) {
        for (const model of getModelsByPlatform(platform)) {
          allowedModels.add(model)
        }
      }

      const presets = normalizedPlatforms.value.length === 0
        ? allModels
        : allModels.filter(model => allowedModels.has(model.value))
      const options = new Map(presets.map(model => [model.value, model]))
      for (const value of [...discoveredModels.value, ...(props.upstreamModels ?? []), ...props.modelValue]) {
        if (!options.has(value)) options.set(value, { value, label: value })
      }
      return [...options.values()]
    })

    const filteredModels = computed(() => {
      const query = searchQuery.value.toLowerCase().trim()
      if (!query) return availableOptions.value
      return availableOptions.value.filter(
        m => m.value.toLowerCase().includes(query) || m.label.toLowerCase().includes(query)
      )
    })

    const toggleDropdown = () => {
      showDropdown.value = !showDropdown.value
      if (!showDropdown.value) searchQuery.value = ''
    }

    const removeModel = (model: string) => {
      emit('update:modelValue', props.modelValue.filter(m => m !== model))
    }

    const toggleModel = (model: string) => {
      if (props.modelValue.includes(model)) {
        removeModel(model)
      } else {
        emit('update:modelValue', [...props.modelValue, model])
      }
    }

    const copyModelId = async (model: string) => {
      await copyToClipboard(model)
    }

    const addCustom = () => {
      const model = customModel.value.trim()
      if (!model) return
      if (model.includes('*')) {
        appStore.showInfo(t('admin.accounts.modelWildcardNotSupported'))
        return
      }
      if (props.modelValue.includes(model)) {
        appStore.showInfo(t('admin.accounts.modelExists'))
        return
      }
      const conflict = props.modelMappings?.find(mapping => mapping.from.trim() === model && mapping.to.trim() && mapping.to.trim() !== model)
      if (conflict) {
        appStore.showInfo(t('admin.accounts.modelMappingConflict', { from: model, to: conflict.to.trim() }))
        return
      }
      emit('update:modelValue', [...props.modelValue, model])
      customModel.value = ''
    }

    const handleEnter = () => {
      if (!isComposing.value) addCustom()
    }

    const fillRelated = () => {
      const newModels = [...new Set([...props.modelValue, ...discoveredModels.value, ...(props.upstreamModels ?? [])])]
      for (const platform of normalizedPlatforms.value) {
        for (const model of getModelsByPlatform(platform)) {
          if (!newModels.includes(model)) {
            newModels.push(model)
          }
        }
      }
      emit('update:modelValue', newModels)
    }

    const syncUpstreamModels = async () => {
      if (isSyncingUpstream.value || !canSyncUpstream.value) return

      const generation = lifecycle.current.generation
      isSyncingUpstream.value = true
      try {
        let result
        if (props.platform === 'stepfun' && props.oauthSessionId) {
          result = { ...await cnOAuthModels(props.oauthSessionId), warnings: [] }
        } else if (props.accountId) {
          result = await accountsAPI.syncUpstreamModels(props.accountId)
        } else if (props.syncCredentials) {
          result = await accountsAPI.syncUpstreamModelsPreview(props.syncCredentials as SyncUpstreamPreviewParams)
        } else {
          return
        }
        if (generation !== lifecycle.current.generation || !lifecycle.current.active) return
        if ('discovery_source' in result && result.discovery_source === 'configured_fallback') {
          appStore.showWarning(t('admin.accounts.grokModelDiagnostics.configuredFallback'))
          return
        }

        const upstreamModels = [...new Set(result.models.map(model => model.trim()).filter(Boolean))]
        discoveredModels.value = upstreamModels
        if (upstreamModels.length === 0) {
          appStore.showInfo(t('admin.accounts.syncUpstreamModelsEmpty'))
          return
        }

        if (!props.accountId && !props.oauthSessionId) {

          emit('upstream-synced')
        }

        const newModels = [...props.modelValue]
        let addedCount = 0
        for (const model of upstreamModels) {
          if (!newModels.includes(model)) {
            newModels.push(model)
            addedCount += 1
          }
        }

        emit('update:modelValue', newModels)
        const warnings = result.warnings ?? []
        const hasPartialMetadata = warnings.some(
          warning => warning.code === 'upstream_model_metadata_partial'
        )
        const hasIncompleteMetadata = warnings.some(
          warning => warning.code === 'upstream_model_metadata_incomplete'
        )
        if (hasIncompleteMetadata) {
          appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
          return
        }
        if (addedCount > 0) {
          appStore.showSuccess(t('admin.accounts.syncUpstreamModelsSuccess', { count: addedCount, total: upstreamModels.length }))
        } else {
          appStore.showInfo(t('admin.accounts.syncUpstreamModelsNoChanges', { count: upstreamModels.length }))
        }
        if (hasPartialMetadata) {
          appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataPartial'))
        }
      } catch (error) {
        if (generation !== lifecycle.current.generation || !lifecycle.current.active) return
        const message = extractApiErrorMessage(error, t('admin.accounts.syncUpstreamModelsFailed'))
        appStore.showError(t('admin.accounts.syncUpstreamModelsError', { message }))
      } finally {
        if (generation === lifecycle.current.generation && lifecycle.current.active) {
          isSyncingUpstream.value = false
          if (props.accountId) emit('upstream-sync-finished')
        }
      }
    }

    const clearAll = () => {
      emit('update:modelValue', [])
    }


    const $expose = { syncUpstreamModels, get isSyncingUpstream() { return isSyncingUpstream.value } }
    return { t, toggleDropdown, removeModel, toggleModel, copyModelId, fillRelated, syncUpstreamModels, clearAll, handleEnter, addCustom, searchQuery, filteredModels, showDropdown, isSyncingUpstream, canSyncUpstream, isComposing, customModel, $expose }
  }, props)
  const { t, toggleDropdown, removeModel, toggleModel, copyModelId, fillRelated, syncUpstreamModels, clearAll, handleEnter, addCustom, searchQuery, filteredModels, showDropdown, isSyncingUpstream, canSyncUpstream, isComposing, customModel } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [$s.$expose])
  return (
    <>
      <div className={cls(props.className)} style={props.style}>
              {props.platform === 'stepfun' ? <p className="input-hint mb-3">{t('admin.accounts.stepfunModelDiscoveryHint')}</p> : null}
              <div className="relative mb-3">
                <div className="cursor-pointer rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-2"
                  onClick={toggleDropdown}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {vFor(props.modelValue, (model) => (<span className="inline-flex items-center justify-between gap-1 rounded surface-inset px-2 py-1 text-xs surface-muted"
                        key={model}>
                        <span className="flex items-center gap-1 truncate"><ModelIcon model={model} size="14px" /><span className="truncate">{model}</span></span>
                        <button className="shrink-0 rounded-full hover:surface-hover dark:hover:bg-dark-500 surface-control"
                          type="button"
                          onClick={($event: any) => { $event.stopPropagation(); removeModel(model) }}><Icon className="h-3.5 w-3.5" name="x" size="xs" strokeWidth={2} /></button>
                      </span>))}
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-[var(--surface-edge)] pt-2">
                    <span className="text-xs surface-muted">{t('admin.accounts.modelCount', { count: props.modelValue.length })}</span>
                    <svg className="h-5 w-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path>
                    </svg>
                  </div>
                </div>
                {showDropdown.value ? <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden border border-[var(--surface-edge)] shadow-lg surface-panel">
                    <div className="sticky top-0 border-b border-[var(--surface-edge)] surface-inset p-2">
                      <input className="input w-full text-sm"
                        type="text"
                        placeholder={t('admin.accounts.searchModels')}
                        onClick={($event: any) => { $event.stopPropagation() }}
                        value={searchQuery.value ?? ''}
                        onChange={($event: any) => { searchQuery.value = $event.target.value }} />
                    </div>
                    <div className="max-h-52 space-y-0.5 overflow-auto p-1">
                      {vFor(filteredModels.value, (model) => (<div className="group flex items-center rounded-[var(--surface-radius-item)] hover:surface-hover"
                          data-testid="model-option"
                          key={model.value}>
                          <button className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-sm hover:surface-hover surface-control"
                            type="button"
                            data-testid="select-model"
                            onClick={() => toggleModel(model.value)}>
                            <span className={cls([
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        props.modelValue.includes(model.value)
                          ? 'border-primary-500 bg-primary-500 text-white'
                          : 'border-[var(--surface-edge)]'
                      ])}>
                              {props.modelValue.includes(model.value) ? <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"></path>
                                </svg> : null}
                            </span>
                            <ModelIcon model={model.value} size="18px" />
                            <span className="truncate text-gray-900 dark:text-white">{model.value}</span>
                          </button>
                          <button className="mr-2 rounded p-1.5 opacity-70 transition-colors hover:surface-hover hover:text-primary-600 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 group-hover:opacity-100 dark:hover:bg-dark-500 dark:hover:text-primary-400 surface-control surface-muted"
                            type="button"
                            data-testid="copy-model-id"
                            title={`${t('common.copy')} ${model.value}`}
                            aria-label={`${t('common.copy')} ${model.value}`}
                            onClick={() => copyModelId(model.value)}><Icon name="copy" size="sm" /></button>
                        </div>))}
                      {filteredModels.value.length === 0 ? <div className="px-3 py-4 text-center text-sm surface-muted">{t('admin.accounts.noMatchingModels')}</div> : null}
                    </div>
                  </div> : null}
              </div>
              <div className="mb-4 flex flex-wrap gap-2">
                <button className="rounded-lg border border-blue-200 px-3 py-1.5 text-sm text-blue-600 hover:bg-blue-50/25 dark:border-blue-800 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control"
                  type="button"
                  onClick={fillRelated}>{t('admin.accounts.fillRelatedModels')}</button>
                {canSyncUpstream.value && props.showSyncButton ? <button className="rounded-lg border border-primary-200 px-3 py-1.5 text-sm text-primary-600 hover:bg-primary-50/25 disabled:cursor-not-allowed disabled:opacity-60 dark:border-primary-800 dark:text-primary-400 dark:hover:bg-primary-900/30 surface-control"
                    type="button"
                    data-testid="sync-upstream-models"
                    onClick={syncUpstreamModels}
                    disabled={isSyncingUpstream.value}>
                    {isSyncingUpstream.value ? t('admin.accounts.syncUpstreamModelsLoading') : t('admin.accounts.syncUpstreamModels')}
                  </button> : null}
                <button className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50/25 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/30 surface-control"
                  type="button"
                  onClick={clearAll}>{t('admin.accounts.clearAllModels')}</button>
              </div>
              <div className="mb-3">
                <label className="mb-1.5 block text-sm font-medium surface-muted">{t('admin.accounts.customModelName')}</label>
                <div className="flex gap-2">
                  <input className="input flex-1"
                    type="text"
                    placeholder={t('admin.accounts.enterCustomModelName')}
                    onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); handleEnter() }}
                    onCompositionStart={() => isComposing.value = true}
                    onCompositionEnd={() => isComposing.value = false}
                    value={customModel.value ?? ''}
                    onChange={($event: any) => { customModel.value = $event.target.value }} />
                  <button className="rounded-lg bg-primary-50/[0.15] px-4 py-2 text-sm font-medium text-primary-600 hover:bg-primary-100/25 dark:bg-primary-900/30 dark:text-primary-400 dark:hover:bg-primary-900/50"
                    type="button"
                    onClick={addCustom}>{t('admin.accounts.addModel')}</button>
                </div>
              </div>
            </div>
    </>
  )
}
