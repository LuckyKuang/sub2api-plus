// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/keys/NativeAccessFields.vue
import { useSetup, ref, computed, watch, onUnmounted, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { apiClient } from '@/api/client'
import { Select } from '@/components/common/Select'

interface NativeModel { name: string; platform: string; endpoints: string[]; conversion_endpoints: string[]; group_ids?: number[] }

interface Props { conversionEnabled?: boolean; groupId: number | null; aggregateKeyId?: number; client: string; endpoint: string; baseUrl?: string; apiKey?: string; editable?: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function NativeAccessFields(rawProps: Props) {
  const props = withDefaults(rawProps, { conversionEnabled: false, baseUrl: '', apiKey: '', editable: true })
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()

    const models = ref<NativeModel[]>([])
    const endpoints = ref<string[]>([])
    const configured = computed(() => props.conversionEnabled)
    const loading = ref(false)
    const error = ref('')
    const showValidation = ref(false)
    let controller: AbortController | undefined
    const clients: Record<string, string[]> = {
      codex: ['/v1/responses'], claude: ['/v1/messages'], 'openai-sdk': ['/v1/responses', '/v1/chat/completions'],
      'anthropic-sdk': ['/v1/messages'], opencode: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
      custom: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
    }
    const names: Record<string, string> = { codex: 'Codex', claude: 'Claude Code', 'openai-sdk': 'OpenAI SDK', 'anthropic-sdk': 'Anthropic SDK', opencode: 'OpenCode' }
    const clientOptions = computed(() => Object.keys(clients).map(value => ({ value, label: names[value] || t('nativeAccess.custom'), disabled: !clients[value]!.some(endpoint => endpoints.value.includes(endpoint)) })))
    const endpointOptions = computed(() => endpoints.value.filter(value => (clients[props.client] || []).includes(value)).map(value => ({ value, label: `HTTP ${value}` })))
    const compatibleModels = computed(() => models.value.filter(model => (model.conversion_endpoints ?? []).includes(props.endpoint)))
    const root = computed(() => (props.baseUrl || window.location.origin).replace(/\/(?:v1|v1beta)\/?$/, '').replace(/\/+$/, ''))
    const sdkBase = computed(() => props.endpoint === '/v1/messages' ? root.value : `${root.value}/v1`)
    const modelName = computed(() => compatibleModels.value[0]?.name || 'MODEL')
    const requestUrl = computed(() => `${root.value}${props.endpoint}`)
    const shellQuote = (value: string) => "'" + value.replace(/'/g, "'\"'\"'") + "'"
    const example = computed(() => {
      const key = props.apiKey || 'YOUR_API_KEY'
      const model = modelName.value
      if (props.client === 'codex') return `# config.toml\nmodel = ${JSON.stringify(model)}\nmodel_provider = "composite"\n[model_providers.composite]\nname = "Composite"\nbase_url = ${JSON.stringify(sdkBase.value)}\nwire_api = "responses"\nenv_key = "COMPOSITE_API_KEY"\n\n# COMPOSITE_API_KEY=${key}`
      if (props.client === 'claude') return JSON.stringify({ env: { ANTHROPIC_BASE_URL: sdkBase.value, ANTHROPIC_AUTH_TOKEN: key, ANTHROPIC_MODEL: model } }, null, 2)
      const body = props.endpoint === '/v1/responses' ? { model, input: 'Hello' } : props.endpoint === '/v1/messages' ? { model, max_tokens: 1024, messages: [{ role: 'user', content: 'Hello' }] } : { model, messages: [{ role: 'user', content: 'Hello' }] }
      const headers = props.endpoint === '/v1/messages' ? `-H ${shellQuote(`x-api-key: ${key}`)} \\\n  -H 'anthropic-version: 2023-06-01'` : `-H ${shellQuote(`Authorization: Bearer ${key}`)}`
      return `curl ${shellQuote(requestUrl.value)} \\\n  ${headers} \\\n  -H 'Content-Type: application/json' \\\n  --data ${shellQuote(JSON.stringify(body))}`
    })
    function toggleConversion(enabled: boolean) {
      emit('update:conversionEnabled', enabled)
      if (!enabled) { emit('update:client', ''); emit('update:endpoint', ''); return }
      setClient(props.client || 'custom')
    }
    function setClient(client: string) {
      emit('update:client', client)
      const candidates = endpoints.value.filter(endpoint => clients[client]?.includes(endpoint))
      if (!candidates.includes(props.endpoint)) emit('update:endpoint', candidates[0] || '')
    }
    watch(() => props.aggregateKeyId ? `/keys/${props.aggregateKeyId}/native-access` : props.groupId ? `/groups/${props.groupId}/native-access` : '', async accessUrl => {
      controller?.abort()
      models.value = []; endpoints.value = []; error.value = ''
      if (!accessUrl) { loading.value = false; return }
      const active = new AbortController(); controller = active; loading.value = true
      try {
        const { data } = await apiClient.get<{ models: NativeModel[]; endpoints: string[]; conversion_endpoints: string[] }>(accessUrl, { signal: active.signal })
        if (active.signal.aborted) return
        if (!data || !Array.isArray(data.models) || !Array.isArray(data.conversion_endpoints)) throw new Error('Invalid capabilities response')
        models.value = data.models; endpoints.value = data.conversion_endpoints
        const client = props.client || 'custom'
        if (configured.value && !props.endpoint && props.editable) setClient(client)
      } catch {
        if (!active.signal.aborted) error.value = t('nativeAccess.loadFailed')
      } finally { if (controller === active) loading.value = false }
    }, { immediate: true })
    onUnmounted(() => controller?.abort())
    const validSelection = computed(() => !loading.value && !error.value && endpointOptions.value.some(option => option.value === props.endpoint) && compatibleModels.value.length > 0)
    function validate() { showValidation.value = true; return !configured.value || validSelection.value }


    const $expose = { validate }
    return { t, toggleConversion, setClient, emit, copyToClipboard, configured, clientOptions, endpointOptions, loading, error, showValidation, validSelection, sdkBase, requestUrl, example, compatibleModels, models, root, $expose }
  }, props)
  const { t, toggleConversion, setClient, emit, copyToClipboard, configured, clientOptions, endpointOptions, loading, error, showValidation, validSelection, sdkBase, requestUrl, example, compatibleModels, models, root } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [])
  return (
    <>
      <section className={cls("surface-subcard space-y-3 p-4", props.className)} data-testid="native-access">
              <p className="text-sm font-medium">{t('nativeAccess.title')}</p>
              <p className="input-hint">{t('nativeAccess.hint')}</p>
              {props.editable ? <label className="flex items-center gap-2 text-sm">
                  <input className="checkbox"
                    type="checkbox"
                    data-testid="composite-conversion-toggle"
                    checked={configured.value}
                    onChange={($event: any) => toggleConversion(($event.target as HTMLInputElement).checked)} />
                  {t('nativeAccess.enableConversion')}
                </label> : null}
              {!configured.value ? <p className="input-hint" data-testid="composite-native-mode">{t('nativeAccess.nativeMode')}</p> : null}
              {configured.value ? <Fragment><p className="input-hint">{t('nativeAccess.conversionHint')}</p><div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      <span className="input-label">{t('nativeAccess.client')}</span>
                      <Select value={props.client}
                        options={clientOptions.value}
                        disabled={!props.editable}
                        onChange={($event: any) => setClient(String($event))} />
                    </label>
                    <label>
                      <span className="input-label">{t('nativeAccess.endpoint')}</span>
                      <Select value={props.endpoint}
                        options={endpointOptions.value}
                        disabled={loading.value || !props.editable}
                        onChange={($event: any) => emit('update:endpoint', String($event))} />
                    </label>
                  </div>{error.value || (showValidation.value && !validSelection.value) ? <p className="text-sm text-red-600" role="alert">{error.value || t('nativeAccess.noConversion')}</p> : null}{props.endpoint ? <Fragment><dl className="space-y-2 text-sm">
                        <div>
                          <dt className="surface-muted">{t('nativeAccess.baseUrl')}</dt>
                          <dd className="select-all break-all font-mono">{sdkBase.value}</dd>
                        </div>
                        <div>
                          <dt className="surface-muted">{t('nativeAccess.requestUrl')}</dt>
                          <dd className="select-all break-all font-mono">{requestUrl.value}</dd>
                        </div>
                      </dl><div className="flex flex-wrap gap-2">
                        <button className="btn btn-secondary btn-sm" type="button" onClick={($event: any) => copyToClipboard(sdkBase.value)}>{t('nativeAccess.copyBase')}</button>
                        {props.apiKey ? <button className="btn btn-secondary btn-sm" type="button" onClick={($event: any) => copyToClipboard(props.apiKey)}>{t('nativeAccess.copyKey')}</button> : null}
                        <button className="btn btn-secondary btn-sm" type="button" onClick={($event: any) => copyToClipboard(example.value)}>{t('nativeAccess.copyExample')}</button>
                      </div><p className="text-xs surface-muted">{t('nativeAccess.models')}</p><ul className="max-h-40 space-y-1 overflow-auto text-xs">
                        {vFor(compatibleModels.value, (model) => (<li key={`${model.platform}:${model.name}`}><span className="font-mono">{model.name}</span>{" · "}{model.platform}</li>))}
                      </ul>{!loading.value && !compatibleModels.value.length ? <p className="text-xs surface-muted">{t('nativeAccess.noModels')}</p> : null}<pre className="max-h-64 overflow-auto rounded-lg surface-inset p-3 text-xs"><code>{example.value}</code></pre></Fragment> : null}</Fragment> : null}
              {loading.value ? <p className="text-xs surface-muted">{t('common.loading')}</p> : null}
              {!configured.value && error.value ? <p className="text-sm text-red-600" role="alert">{error.value}</p> : null}
              {!configured.value && props.apiKey ? <button className="btn btn-secondary btn-sm" type="button" onClick={($event: any) => copyToClipboard(props.apiKey)}>{t('nativeAccess.copyKey')}</button> : null}
              {models.value.length ? <details className="text-xs" open={!configured.value}>
                  <summary className="cursor-pointer">{t('nativeAccess.allModels')}</summary>
                  <div className="mt-2 space-y-2">
                    {vFor(models.value, (model) => (<div key={`${model.platform}:${model.name}`}>
                        <span className="font-mono">{model.name}</span>
                        {" · "}
                        {model.platform}
                        <div className="break-all surface-muted">
                          {model.endpoints.map(endpoint => `${root.value}${endpoint}`).join(' · ') || t('nativeAccess.noModels')}
                        </div>
                        {props.aggregateKeyId && model.group_ids?.length ? <div className="mt-1 space-y-1" data-testid="aggregate-native-groups">
                            <p className="surface-muted">{t('keys.aggregateGroupHeaders')}</p>
                            {vFor(model.group_ids, (id) => (<code className="block select-all" key={id}>{"X-Composite-Group-ID: "}{id}</code>))}
                          </div> : null}
                      </div>))}
                  </div>
                </details> : null}
            </section>
    </>
  )
}
